import json
import os
import re
import time
from datetime import date, timedelta
from functools import lru_cache
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from engine import dt, now


class Unavailable(Exception):
    pass


cache = {}


def code(s):
    if not re.fullmatch("[A-Z0-9-]{1,12}", s):
        raise ValueError()
    return s


@lru_cache(maxsize=1)
def credential(bucket):
    key = os.getenv("RAILRADAR_KEY")
    if not key and os.getenv("SECRET"):
        import boto3

        key = boto3.client("secretsmanager").get_secret_value(
            SecretId=os.environ["SECRET"]
        )["SecretString"]
    if not key:
        raise Unavailable()
    return key


def get(path, **params):
    key = credential(int(time.time() // 300))
    url = "https://api.railradar.in/v1/" + path + "?" + urlencode(params)
    if url in cache and cache[url][0] > time.time():
        return cache[url][1]
    for attempt in range(2):
        try:
            with urlopen(
                Request(url, headers={"X-Api-Key": key}), timeout=2
            ) as response:
                body = json.loads(response.read(4000000))
            if body["success"] is not True:
                raise Unavailable()
            if len(cache) > 128:
                cache.clear()
            cache[url] = (time.time() + (45 if "/live?" in url else 300), body["data"])
            return body["data"]
        except HTTPError as e:
            if e.code < 500 and e.code != 429:
                raise Unavailable() from e
            delay = (
                float(e.headers.get("Retry-After", "0.4"))
                if e.headers.get("Retry-After", "").isdigit()
                else 0.4
            )
            if delay > 1:
                raise Unavailable() from e
        except OSError:
            delay = 0.4
        if not attempt:
            time.sleep(delay)
    raise Unavailable()


def validated(fn):
    def run(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as e:
            raise Unavailable() from e

    return run


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 250:
        raise ValueError()
    return value.strip()


@validated
def stations(q):
    items = get(
        "lookup/search/stations", q=q, lang="hi" if re.search("[ऀ-ॿ]", q) else "en"
    )
    if not isinstance(items, list):
        raise ValueError()
    return [
        dict(code=code(x["code"]), name=label(x["name"]))
        for x in items
        if x.get("isActive", True)
    ]


def dt_from_cache(start, end, day):
    url = f"https://api.railradar.in/v1/trains/between/{start}/{end}?date={day}"
    return (
        now()
        - timedelta(
            seconds=max(0, time.time() - cache.get(url, (time.time() + 300,))[0] + 300)
        )
    ).isoformat()


@validated
def services(start, end, day):
    d = date.fromisoformat(day)
    rows = []
    items = get(f"trains/between/{code(start)}/{code(end)}", date=day)["trains"]
    if not isinstance(items, list):
        raise ValueError()
    for item in items:
        a, b, t = item["from"], item["to"], item["train"]
        if item.get("cancelled") or str(item.get("status", "")).lower() in (
            "cancelled",
            "canceled",
        ):
            continue
        if a["code"] != start or b["code"] != end:
            continue
        dep = dt(day + "T" + a["departure"])
        arr = dt(day + "T" + b["arrival"]) + timedelta(days=b["day"] - a["day"])
        if arr <= dep or not t["number"] or not t["name"]:
            raise ValueError()
        rows.append(
            dict(
                number=label(t["number"]),
                name=label(t["name"]),
                dep=dep.isoformat(),
                arr=arr.isoformat(),
                km=int(item["distance"])
                if isinstance(item.get("distance"), (float, int))
                and item["distance"] > 0
                else None,
                kind=t.get("type"),
                fromName=a.get("name"),
                toName=b.get("name"),
                start=start,
                end=end,
                classes=t.get("classes")
                if isinstance(t.get("classes"), list)
                else None,
                runDays=t.get("runDays")
                if isinstance(t.get("runDays"), list)
                else None,
                count=item.get("totalHaltsBetween"),
                fetched=dt_from_cache(start, end, day),
                origin=(d - timedelta(days=a["day"] - 1)).isoformat(),
            )
        )
    return rows


@validated
def observe(train, via, arrival):
    x = get("trains/" + quote(train["number"], safe="") + "/live", date=train["origin"])
    if (
        x["trainNumber"] != train["number"]
        or x["startDate"] != train["origin"]
        or x["isLive"] is not True
        or x.get("exceptions")
    ):
        raise Unavailable()
    stop = next(s for s in x["route"] if s["stationCode"] == via and s.get("isHalt"))
    stamp = dt(x["lastUpdatedAt"])
    if (
        stamp > now()
        or not isinstance(x.get("status"), str)
        or not x["status"]
        or x["status"].lower() in ("cancelled", "canceled", "diverted")
    ):
        raise Unavailable()
    actual = stop.get("actualArrival" if arrival else "actualDeparture")
    if actual and dt(actual) > now():
        raise Unavailable()
    delay = (
        int((dt(actual) - dt(train["arr" if arrival else "dep"])).total_seconds() // 60)
        if actual
        else x["delayMinutes"]
    )
    if type(delay) is not int or delay < 0:
        raise Unavailable()
    passed = [
        s.get("stationCode")
        for s in x["route"]
        if s.get("actualDeparture") or s.get("actualArrival")
    ]
    return dict(
        lastStation=passed[-1] if passed else None,
        delay=delay,
        stamp=stamp.isoformat(),
        platform=stop.get("platform"),
        status=x["status"],
        actual=bool(actual),
    )


if os.getenv("FOGGUARD_TIMETABLE") == "1":
    import timetable

    provider_services = services

    def services(start, end, day):
        code(start)
        code(end)
        if os.getenv("RAILRADAR_KEY") or os.getenv("SECRET"):
            try:
                return provider_services(start, end, day)
            except Unavailable:
                pass
        return timetable.services(start, end, day)
