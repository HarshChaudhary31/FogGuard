import os
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def now():
    return datetime.now(IST)


def dt(value):
    d = datetime.fromisoformat(value)
    return d.astimezone(IST) if d.tzinfo else d.replace(tzinfo=IST)


def mins(n):
    return timedelta(minutes=n)


def setting(key, default):
    return int(os.getenv(key, default))


def num(p, k):
    v = p[k]
    if type(v) is not int or not 0 <= v <= 10080:
        raise ValueError(k)
    return v


def transfer(p):
    incoming = str(p.get("inPlatform") or "").strip().casefold()
    outgoing = str(p.get("outPlatform") or "").strip().casefold()
    known = bool(incoming and outgoing)
    change = num(p, "change")
    if known and incoming == outgoing:
        change = 0
    buffer = num(p, "buffer") if "buffer" in p else setting("BUFFER", 5)
    walk = num(p, "walk") + num(p, "access")
    return dict(
        significant=setting("SIGNIFICANT_DELAY", 15),
        cooldown=setting("COOLDOWN", 30),
        required=walk + change + buffer,
        transfer=walk + change,
        buffer=buffer,
        change=change,
        known=known or bool(p.get("platforms")),
    )


def required(p):
    return transfer(p)["required"]


def assess(p, trend=0):
    a, b = dt(p["arrival"]), dt(p["departure"])
    if not a < b <= a + timedelta(days=2):
        raise ValueError()
    details = transfer(p)
    need = details["required"]
    if any(p.get(k) is None for k in ("first", "second", "age")):
        return dict(
            risk="Unknown",
            reason="missing",
            confidence="Unavailable",
            **details,
            alert=False,
        )
    age = num(p, "age")
    a += mins(num(p, "first"))
    b += mins(num(p, "second"))
    available = int((b - a).total_seconds() // 60)
    margin = available - need
    unknown = not details["known"]
    spread = (
        (num(p, "extra") if "extra" in p else 0)
        + age // max(1, setting("AGE_DIVISOR", 2))
        + max(0, trend)
        + (setting("PLATFORM", 5) if unknown else 0)
    )
    stale = age >= setting("STALE", 30)
    weak = bool(p.get("fog")) or unknown or age > setting("FRESH", 10) or trend > 0
    if stale:
        r, why = "Unknown", "stale"
    elif available <= 0:
        r, why = "Missed", "order"
    elif margin - spread <= setting("HIGH", 0):
        r, why = "High Risk", "tight"
    elif margin - spread < setting("SAFE", 10):
        r, why = "Moderate Risk", "limited" if weak else "small"
    else:
        r, why = "Safe", "enough"
    return dict(
        fog=p.get("fog"),
        weatherStamp=p.get("weatherStamp"),
        risk=r,
        reason=why,
        **details,
        available=available,
        margin=margin,
        safetyMargin=margin - spread,
        spread=spread,
        age=age,
        arrival=a.isoformat(),
        departure=b.isoformat(),
        confidence="Low" if stale else "Limited" if weak else "High",
        alert=r in ("Moderate Risk", "High Risk", "Missed"),
    )


def rank(rows, report, exclude="", clock=None, *, start=None, end=None, earliest=False):
    ready = dt(report["arrival"]) + mins(report["required"] + report["spread"])
    out = []
    for row in rows:
        dep = dt(row["dep"])
        if (
            (start and row.get("start") != start)
            or (end and row.get("end") != end)
            or not row.get("arr")
            or dt(row["arr"]) <= dep
            or row.get("cancelled")
            or str(row.get("status", "")).lower() in ("cancelled", "canceled")
            or row["number"] == exclude
            or dep < ready
            or dep <= (clock or now())
        ):
            continue
        out.append(
            dict(
                row,
                wait=int((dep - dt(report["arrival"])).total_seconds() // 60),
                slack=int((dep - ready).total_seconds() // 60),
            )
        )
    if earliest:
        return sorted(out, key=lambda x: (dt(x["dep"]), dt(x["arr"])))[:5]
    return sorted(out, key=lambda x: (x["arr"], x["dep"], -x["slack"]))[:5]
