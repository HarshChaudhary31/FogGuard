import json
import os
import re
import time
from datetime import date
from threading import Lock
from urllib.parse import quote, urlencode
from urllib.request import urlopen

import rail
import timetable as tt
from engine import dt, mins, now, required, setting

locks = [Lock() for _ in range(32)]
weather_cache = {}


@rail.validated
def weather(code):
    point = tt.place(code)
    if not point.get("lat"):
        raise rail.Unavailable()
    with locks[hash(code) % 32]:
        if weather_cache.get(code, (0,))[0] > time.time():
            return weather_cache[code][1]
        query = urlencode(
            dict(
                latitude=point["lat"],
                longitude=point["lon"],
                current="temperature_2m,relative_humidity_2m,visibility,weather_code",
                timezone="Asia/Kolkata",
            )
        )
        with urlopen(
            "https://api.open-meteo.com/v1/forecast?" + query, timeout=5
        ) as response:
            value = json.load(response)["current"]
        stamp = dt(value["time"])
        if (
            any(
                type(value[k]) not in (float, int)
                for k in ("temperature_2m", "relative_humidity_2m", "weather_code")
            )
            or abs((now() - stamp).total_seconds()) > 7200
        ):
            raise rail.Unavailable()
        result = dict(
            stamp=stamp.isoformat(),
            temperature=value["temperature_2m"],
            humidity=value["relative_humidity_2m"],
            visibility=value["visibility"],
            fog=value["weather_code"] in (45, 48),
        )
        if len(weather_cache) > 512:
            weather_cache.clear()
        weather_cache[code] = (time.time() + 900, result)
        return result


@rail.validated
def live(number, day):
    with locks[hash(number) % 32]:
        data = rail.get("trains/" + quote(number, safe="") + "/live", date=day)
    if data["trainNumber"] != number or data["startDate"] != day:
        raise rail.Unavailable()
    stamp = dt(data["lastUpdatedAt"])
    age = (now() - stamp).total_seconds() / 60
    if age < 0:
        raise rail.Unavailable()
    rows = []
    for s in data["route"]:
        if not s.get("isHalt"):
            continue
        row = dict(
            **tt.place(rail.code(s["stationCode"])),
            platform=s.get("platform"),
            distance=s.get("distance"),
            status=s.get("status"),
        )
        for field, key in (
            ("scheduledArrival", "arr"),
            ("scheduledDeparture", "dep"),
            ("actualArrival", "actualArr"),
            ("actualDeparture", "actualDep"),
        ):
            if s.get(field):
                value = dt(s[field])
                if field.startswith("actual") and value > now():
                    raise rail.Unavailable()
                row[key] = value.isoformat()
        rows.append(row)
    if not rows:
        raise rail.Unavailable()
    delay = data.get("delayMinutes")
    if type(delay) is not int:
        delay = None
    loc = data.get("currentLocation") or {}
    remaining = None
    if isinstance(loc.get("distanceFromOriginKm"), (int, float)) and isinstance(
        rows[-1]["distance"], (int, float)
    ):
        remaining = max(0, rows[-1]["distance"] - loc["distanceFromOriginKm"])
    fresh = (
        data.get("isLive") is True
        and age < setting("STALE", 30)
        and not data.get("exceptions")
    )
    eta = None
    if (
        fresh
        and delay is not None
        and rows[-1].get("arr")
        and not rows[-1].get("actualArr")
        and not data.get("exceptions")
        and data["status"].lower() not in ("cancelled", "diverted", "canceled")
    ):
        est = dt(rows[-1]["arr"]) + mins(delay)
        if est > now():
            eta = est.isoformat()
    return dict(
        number=number,
        name=rail.label(data["trainName"]),
        stamp=stamp.isoformat(),
        fresh=fresh,
        status=rail.label(data["status"]),
        delay=delay,
        remaining=remaining,
        eta=eta,
        stops=rows,
        last=loc.get("stationCode")
        or (data.get("previousHalt") or {}).get("stationCode"),
        next=(data.get("nextHalt") or {}).get("stationCode"),
        expires=(stamp + mins(setting("STALE", 30))).isoformat(),
    )


def lookup(p):
    op = p["op"]
    if op == "config":
        return dict(
            revision=tt.revision,
            liveEnabled=bool(os.getenv("SECRET") or os.getenv("RAILRADAR_KEY")),
            buffer=setting("BUFFER", 5),
            interval=max(60, setting("LIVE_REFRESH", 120)),
            significant=setting("SIGNIFICANT_DELAY", 15),
        )
    if op in ("station", "train"):
        q = p["q"].strip()
        if not 1 <= len(q) <= 80:
            raise ValueError()
        if op == "station" and (os.getenv("RAILRADAR_KEY") or os.getenv("SECRET")):
            try:
                matches = rail.stations(q)
                if matches:
                    return matches
            except rail.Unavailable:
                pass
        return tt.search(q, op == "train")
    if op == "weather":
        return weather(rail.code(p["code"]))
    day = date.fromisoformat(p["day"]).isoformat()
    if op in ("route", "live"):
        number = p["number"]
        if not re.fullmatch("[A-Za-z0-9 _/-]{1,20}", number):
            raise ValueError()
        return live(number, day) if op == "live" else tt.route(number, day)
    start, end = rail.code(p["start"]), rail.code(p["end"])
    if start == end or date.fromisoformat(day) < now().date():
        raise ValueError()
    if op == "between":
        return rail.services(start, end, day)
    if op == "suggest":
        return tt.connections(start, end, day, required(p), int(time.time() / 60))
    raise ValueError()
