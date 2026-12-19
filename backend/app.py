import json
import logging
import os
import time
import uuid
from datetime import date, timedelta

import rail
from engine import assess, dt, mins, now, rank, required, setting


def aws():
    import boto3
    from botocore.config import Config

    return boto3.resource("dynamodb").Table(os.environ["TABLE"]), boto3.client(
        "sns",
        config=Config(
            retries={"mode": "standard", "total_max_attempts": 3},
            connect_timeout=2,
            read_timeout=4,
        ),
    )


def stamp():
    return int(time.time())


def key(uid, id):
    return dict(uid=uid, id=id)


def read(db, uid, id):
    return db.get_item(Key=key(uid, id), ConsistentRead=True).get("Item", {})


def save(db, row, version):
    row.update(version=version + 1, updated=now().isoformat())
    args = dict(ConditionExpression="attribute_not_exists(id)")
    if version:
        args = dict(
            ConditionExpression="#v = :v",
            ExpressionAttributeNames={"#v": "version"},
            ExpressionAttributeValues={":v": version},
        )
    db.put_item(Item=row, **args)


def pages(db, **kwargs):
    while True:
        res = db.query(**kwargs)
        yield from res["Items"]
        if "LastEvaluatedKey" not in res:
            return
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]


def weather_context(via, data):
    # Reduce confidence only. Weather is never evidence of train delay.
    if os.getenv("WEATHER_RISK") != "1":
        return
    from network import weather

    try:
        w = weather(via)
        data["fog"] = w["fog"] or (
            w["visibility"] is not None
            and w["visibility"] < setting("LOW_VISIBILITY", 1000)
        )
        data["weatherStamp"] = w["stamp"]
    except rail.Unavailable:
        pass


def check_option(row, via):
    from network import live

    try:
        run = live(row["number"], row["origin"])
        if run["status"].lower() in ("cancelled", "canceled", "diverted"):
            return None
        stop = next((x for x in run["stops"] if x["code"] == via), None)
        if not stop or stop.get("actualDep"):
            return None
        if run["fresh"] and run["delay"] is not None:
            delay = mins(run["delay"])
            return dict(
                row,
                dep=(dt(row["dep"]) + delay).isoformat(),
                arr=(dt(row["arr"]) + delay).isoformat(),
                scheduledDep=row["dep"],
                observedAt=run.get("stamp"),
                projected=True,
            )
    except rail.Unavailable:
        pass
    return row


def options(p, r):
    if not r["alert"]:
        return
    try:
        day = (
            dt(p.get("next") or p["departure"]).date()
            if "next" in p or "departure" in p
            else dt(r["departure"]).date()
        )
        rows = rail.services(p["via"], p["end"], day.isoformat())
        best = rank(rows, r, p.get("two", ""), earliest=True)
        if best and "next" in p and (os.getenv("SECRET") or os.getenv("RAILRADAR_KEY")):
            from concurrent.futures import ThreadPoolExecutor

            with ThreadPoolExecutor(max_workers=5) as pool:
                checked = pool.map(lambda x: check_option(x, p["via"]), best)
                best = rank(
                    [x for x in checked if x], r, p.get("two", ""), earliest=True
                )
        r["alternatives"] = best
    except (rail.Unavailable, KeyError, ValueError):
        r["alternatives"] = None


def plan(p):
    if (
        len({rail.code(p[k]) for k in ("start", "via", "end")}) != 3
        or p["one"] == p["two"]
    ):
        raise ValueError()
    a, b = [date.fromisoformat(p[k]) for k in ("day", "next")]
    if not now().date() <= a <= b <= a + timedelta(days=7):
        raise ValueError()
    first, second = [
        next(x for x in rail.services(p[s], p[e], p[d]) if x["number"] == p[t])
        for s, e, d, t in [
            ("start", "via", "day", "one"),
            ("via", "end", "next", "two"),
        ]
    ]
    gap = dt(second["dep"]) - dt(first["arr"])
    if (
        dt(first["dep"]) <= now()
        or not mins(required(p)) <= gap <= timedelta(days=2)
        or gap <= mins(0)
    ):
        raise ValueError()
    return first, second


def subscription(sns, profile):
    if not profile.get("topic"):
        return "Off"
    page = sns.list_subscriptions_by_topic(TopicArn=profile["topic"])
    subs = page["Subscriptions"]
    if len(subs) != 1 or page.get("NextToken"):
        return "Pending"
    sub = subs[0]
    return (
        "Confirmed"
        if sub.get("Protocol") == "email"
        and sub["Endpoint"] == profile["email"]
        and sub["SubscriptionArn"].startswith("arn:")
        else "Pending"
    )


def private(uid, email, path, p, services=None):
    db, sns = services or aws()
    profile = read(db, uid, "profile")
    if not profile:
        profile = dict(**key(uid, "profile"), email=email)
        save(db, profile, 0)
    if profile["email"] != email:
        raise PermissionError()
    if path == "state":
        rows = [
            x
            for x in pages(
                db,
                KeyConditionExpression="uid = :u",
                ExpressionAttributeValues={":u": uid},
                ConsistentRead=True,
            )
            if x["id"].startswith(("j#", "n#"))
        ]
        return dict(
            email=email,
            subscription=subscription(sns, profile),
            rows=sorted(rows, key=lambda x: x["updated"], reverse=True),
        )
    if path == "alerts":
        if type(p["enable"]) is not bool:
            raise ValueError()
        if p["enable"] is True and not profile.get("topic"):
            arn = sns.create_topic(Name=os.environ["PREFIX"] + str(uuid.uuid4()))[
                "TopicArn"
            ]
            sns.subscribe(TopicArn=arn, Protocol="email", Endpoint=email)
            profile["topic"] = arn
        elif p["enable"] is False and profile.get("topic"):
            sns.delete_topic(TopicArn=profile.pop("topic"))
        save(db, profile, profile["version"])
        return {}
    if path == "delete":
        id = p["id"]
        if not id.startswith("j#"):
            raise ValueError()
        old = read(db, uid, id)
        if (
            old.get("phase") not in ("completed", "cancelled")
            or old["version"] != p["version"]
        ):
            raise ValueError()
        db.delete_item(
            Key=key(uid, id),
            ConditionExpression="#v = :v AND #p = :p",
            ExpressionAttributeNames={"#v": "version", "#p": "phase"},
            ExpressionAttributeValues={":v": old["version"], ":p": old["phase"]},
        )
        return {}
    if path not in ("save", "cancel"):
        raise ValueError()
    id = p.get("id")
    old = {}
    if id:
        if not id.startswith("j#"):
            raise ValueError()
        old = read(db, uid, id)
        if old.get("phase") != "active" or old["version"] != p["version"]:
            raise ValueError()
    if path == "cancel":
        if not old:
            raise ValueError()
        old.pop("due", None)
        old.update(phase="cancelled")
        save(db, old, old["version"])
        return {}
    if not id:
        request = str(uuid.UUID(p["requestId"]))
        prior = read(db, uid, "j#" + request)
        if prior:
            return prior
    if p.get("direct") is True:
        start, end = rail.code(p["start"]), rail.code(p["end"])
        if start == end or date.fromisoformat(p["day"]) < now().date():
            raise ValueError()
        first = next(
            x
            for x in rail.services(start, end, p["day"])
            if x["number"] == p["one"] and dt(x["dep"]) > now()
        )
        row = dict(
            **key(uid, id or "j#" + request),
            phase="active",
            p={k: p[k] for k in ("start", "end", "day", "one", "direct")},
            first=first,
            due=int(dt(first["arr"]).timestamp()),
        )
        save(db, row, old.get("version", 0))
        return row
    first, second = plan(p)
    fields = {
        k: p[k]
        for k in [
            "start",
            "via",
            "end",
            "day",
            "next",
            "one",
            "two",
            "walk",
            "change",
            "access",
        ]
    }
    row = dict(
        **key(uid, id or "j#" + request),
        phase="active",
        p=fields,
        first=first,
        second=second,
        due=int((dt(first["dep"]) - mins(setting("LEAD", 60))).timestamp()),
    )
    if old:
        for field in ("sent", "last"):
            if field in old:
                row[field] = old[field]
    save(db, row, old.get("version", 0))
    return row


def escalate(row, r):
    levels = ["Safe", "Moderate Risk", "High Risk", "Missed"]
    return (
        r["alert"]
        and levels.index(r["risk"]) > levels.index(row.get("sent", "Safe"))
        and (
            r["risk"] in ("High Risk", "Missed")
            or stamp() - row.get("last", 0) >= setting("COOLDOWN", 30) * 60
        )
    )


def monitor(db, sns, row):
    uid, id, p = row["uid"], row["id"], row["p"]
    version = row["version"]
    if p.get("direct"):
        if dt(row["first"]["arr"]) <= now():
            row.pop("due", None)
            row.update(phase="completed")
            save(db, row, version)
        return
    if (
        dt(row["second"]["arr"])
        + mins(setting("GRACE", 360) + row.get("report", {}).get("second", 0))
        < now()
    ):
        row.pop("due")
        row.update(phase="completed")
        save(db, row, version)
        return
    row["due"] = stamp() + setting("INTERVAL", 5) * 60 - 15
    data = dict(p, arrival=row["first"]["arr"], departure=row["second"]["dep"])
    try:
        a, b = [
            rail.observe(row[k], p["via"], k == "first") for k in ("first", "second")
        ]
        age = int((now() - min(dt(a["stamp"]), dt(b["stamp"]))).total_seconds() // 60)
        data.update(
            first=a["delay"],
            second=b["delay"],
            age=age,
            inPlatform=a["platform"],
            outPlatform=b["platform"],
        )
        previous = row.get("report", {})
        trend = max(0, a["delay"] - int(previous.get("first", a["delay"]))) + max(
            0, int(previous.get("second", b["delay"])) - b["delay"]
        )
        weather_context(p["via"], data)
        r = assess(data, trend)
        r.update(first=a["delay"], second=b["delay"], observations=[a, b])
        if not a["actual"] and dt(r["arrival"]) < now() - mins(setting("FRESH", 10)):
            r.update(
                risk="Unknown", reason="missing", confidence="Unavailable", alert=False
            )
        if not b["actual"] and dt(r["departure"]) <= now() and r["risk"] != "Unknown":
            r.update(
                risk="Unknown", reason="missing", confidence="Unavailable", alert=False
            )
        if b["actual"] and r["risk"] != "Unknown":
            row.update(phase="completed")
            row.pop("due")
        options(p, r)
    except (rail.Unavailable, ValueError):
        r = assess(
            dict(p, first=None, arrival=data["arrival"], departure=data["departure"])
        )
    r["assessed"] = now().isoformat()
    r["expiresAt"] = (
        now() + mins(max(0, setting("STALE", 30) - r.get("age", 0)))
    ).isoformat()
    if r["reason"] == "missing":
        previous = row.get("report", {})
        if previous.get("observations"):
            r["observations"] = previous["observations"]
    if r.get("observations") and r["risk"] != "Unknown":
        r["expiresAt"] = (
            min(dt(o["stamp"]) for o in r["observations"]) + mins(setting("STALE", 30))
        ).isoformat()
    row["report"] = r
    if r["risk"] == "Safe":
        row.pop("sent", None)
    profile = read(db, uid, "profile")
    try:
        send = escalate(row, r) and subscription(sns, profile) == "Confirmed"
    except Exception:
        logging.error("Subscription check unavailable")
        send = False
    if send:
        row.update(sent=r["risk"], last=stamp())
    save(db, row, version)
    db.put_item(
        Item=dict(
            **key("obs#" + uid, id + "#" + str(stamp())),
            report=r,
            updated=row["updated"],
            expires=stamp() + 604800,
        )
    )
    if send:
        msg = f"{p['one']} → {p['two']} at {p['via']}: {r['risk']}. {r['available']} min available, {r['required']} required. Safety margin {r['safetyMargin']} min, uncertainty allowance {r['spread']} min. Checked {row['updated']}."
        for x in r.get("alternatives") or []:
            msg += f"\n{'Projected' if x.get('projected') else 'Scheduled'}: {x['number']} at {x['dep']}"
        note = dict(
            **key(uid, "n#" + str(uuid.uuid4())), message=msg, delivery="Pending"
        )
        save(db, note, 0)
        try:
            result = sns.publish(
                TopicArn=profile["topic"],
                Message=msg,
                Subject="FogGuard connection alert",
            )
            note.update(delivery="Submitted", messageId=result["MessageId"])
        except Exception as exc:
            note.update(delivery="Unconfirmed")
            logging.error("SNS submission failed: %s", type(exc).__name__)
        save(db, note, 1)


def tick(context):
    failed = False
    db, sns = aws()
    for row in pages(
        db,
        IndexName="Due",
        KeyConditionExpression="phase = :a AND due <= :t",
        ExpressionAttributeValues={":a": "active", ":t": stamp()},
    ):
        if context.get_remaining_time_in_millis() < 45000:
            break
        try:
            monitor(db, sns, json.loads(json.dumps(row, default=int)))
        except Exception:
            failed = True
            logging.error("Monitor failed", exc_info=False)
    if failed:
        raise RuntimeError("One or more journeys could not be monitored")


def route(event, services=None):
    path = event["rawPath"].split("/")[-1]
    if len(event["body"]) > 8192:
        raise ValueError()
    p = json.loads(event["body"])
    if not isinstance(p, dict):
        raise ValueError()
    if path == "rail":
        from network import lookup

        return lookup(p)
    if path == "simulate":
        if p.get("demo") is True:
            from demo import simulate

            return simulate(p)
        assessment_only = p.get("assessmentOnly") is True
        p = {
            k: v
            for k, v in p.items()
            if k
            in {
                "arrival",
                "departure",
                "first",
                "second",
                "age",
                "walk",
                "change",
                "access",
                "platforms",
                "extra",
                "via",
                "end",
                "two",
            }
        }
        for k in ("via", "end", "two"):
            if not isinstance(p.get(k, ""), str):
                raise ValueError()
        if type(p.get("platforms", False)) is not bool:
            raise ValueError()
        r = assess(p)
        if not assessment_only:
            options(p, r)
        return r
    claims = event.get("requestContext", {}).get("authorizer", {}).get("lambda", {})
    if (
        claims.get("role") != "authenticated"
        or not claims.get("email")
        or not str(claims.get("uid", "")).startswith("sb#")
    ):
        raise PermissionError()
    if (
        path == "stations"
        and isinstance(p["q"], str)
        and 1 <= len(p["q"].strip()) <= 100
    ):
        return rail.stations(p["q"])
    if path == "trains":
        if date.fromisoformat(p["day"]) < now().date():
            raise ValueError()
        return rail.services(rail.code(p["start"]), rail.code(p["end"]), p["day"])
    return private(claims["uid"], claims["email"], path, p, services)


def handler(event, context, *, services=None):
    if event.get("source") == "aws.events":
        return tick(context)
    try:
        status, body = 200, route(event, services)
    except PermissionError:
        status, body = 401, {"error": "auth"}
    except rail.Unavailable:
        status, body = 503, {"error": "provider"}
    except (
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        StopIteration,
        OverflowError,
    ):
        status, body = 400, {"error": "invalid"}
    except Exception:
        logging.error("Operation failed")
        status, body = 500, {"error": "failed"}
    return dict(
        statusCode=status,
        headers={"content-type": "application/json", "cache-control": "no-store"},
        body=json.dumps(body, default=int),
    )


def guest(event, context):
    return handler(
        {
            "rawPath": "/rail" if event.get("rawPath") == "/rail" else "/simulate",
            "body": event.get("body", ""),
        },
        context,
    )
