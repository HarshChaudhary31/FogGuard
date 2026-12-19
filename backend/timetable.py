"""Indexed schedule snapshot. No claim that a service is running today."""

import gzip
import json
import re
from collections import defaultdict
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

from engine import dt, mins, now

with gzip.open(Path(__file__).with_name("india.json.gz"), "rt") as f:
    stations, trains, revision, source_date = json.load(f)


def words(s):
    return re.findall(r"\w+", s.casefold())


def index(bucket, text, key):
    for w in words(text):
        for n in range(1, min(4, len(w)) + 1):
            bucket[w[:n]].add(key)


locations = defaultdict(set)
numbers = defaultdict(set)
departures = defaultdict(list)
arrivals = defaultdict(list)
by_number = {}
for c, v in stations.items():
    index(locations, f"{c} {v[0]} {v[3]}", c)
for train in trains:
    number, name, days, stops, kind, total = train
    by_number[number] = train
    index(numbers, number + " " + name, number)
    for i, s in enumerate(stops):
        if s[2] and i < len(stops) - 1:
            departures[s[0]].append((train, i))
        if s[1] and i:
            arrivals[s[0]].append((train, i))


@lru_cache(512)
def search(q, train=False):
    terms = words(q)
    if not terms:
        return []
    q = " ".join(terms)
    bucket = numbers if train else locations
    result = []
    for c in bucket.get(terms[0][:4], ()):
        name = by_number[c][1] if train else stations[c][0]
        city = "" if train else stations[c][3]
        text = f"{c} {name} {city}".lower()
        if all(w in text for w in terms):
            result.append(
                (
                    (
                        c.lower() != q,
                        name.lower() != q,
                        not name.lower().startswith(q),
                        not c.lower().startswith(q),
                        -len(departures.get(c, ())),
                        c,
                    ),
                    dict(code=c, name=name, city=city),
                )
            )
    return [x[1] for x in sorted(result)[:16]]


def place(code):
    v = stations.get(code, [code, None, None])
    result = dict(code=code, name=v[0])
    if v[1] and v[2]:
        result.update(lat=v[1], lon=v[2])
    return result


def stamp(s, origin, i):
    return (
        dt(origin.isoformat() + "T" + s[i]) + timedelta(days=s[3] - 1) if s[i] else None
    )


def segment(train, i, j, origin):
    number, name, days, stops, kind, total = train
    a, b = stops[i], stops[j]
    try:
        dep, arr = stamp(a, origin, 2), stamp(b, origin, 1)
    except ValueError:
        return None
    if not dep or not arr or arr <= dep:
        return None
    km = (
        b[4] - a[4]
        if b[4] and a[4] is not None and b[4] > a[4]
        else total
        if i == 0 and j == len(stops) - 1 and total
        else None
    )
    return dict(
        number=number,
        name=name,
        origin=origin.isoformat(),
        dep=dep.isoformat(),
        arr=arr.isoformat(),
        offline=True,
        days=days,
        kind=kind,
        km=km,
        fromName=place(a[0])["name"],
        toName=place(b[0])["name"],
        count=j - i - 1,
        start=a[0],
        end=b[0],
        source=revision[:10],
        sourceDate=source_date,
    )


@lru_cache(256)
def services(start, end, day):
    d = date.fromisoformat(day)
    rows = {}
    for train, i in departures.get(start, ()):
        stops = train[3]
        origin = d - timedelta(days=stops[i][3] - 1)
        if origin.weekday() not in train[2]:
            continue
        for j in range(i + 1, len(stops)):
            if stops[j][0] == end:
                row = segment(train, i, j, origin)
                if row:
                    rows[train[0]] = row
                break
    return sorted(rows.values(), key=lambda r: r["dep"])


def route(number, day):
    train = by_number.get(number)
    if not train:
        raise ValueError()
    origin = date.fromisoformat(day)
    rows = []
    for s in train[3]:
        try:
            a, b = stamp(s, origin, 1), stamp(s, origin, 2)
        except ValueError:
            continue
        rows.append(
            dict(**place(s[0]), arr=a and a.isoformat(), dep=b and b.isoformat())
        )
    return dict(
        number=number,
        name=train[1],
        kind=train[4],
        days=train[2],
        km=train[5],
        scheduled=origin.weekday() in train[2],
        stops=rows,
        source=revision[:10],
        sourceDate=source_date,
    )


@lru_cache(64)
def connections(start, end, day, need, minute):
    d = date.fromisoformat(day)
    incoming = defaultdict(list)
    for train, i in departures.get(start, ()):
        stops = train[3]
        origin = d - timedelta(days=stops[i][3] - 1)
        if origin.weekday() not in train[2]:
            continue
        for j in range(i + 1, len(stops)):
            via = stops[j][0]
            if via in (start, end) or via not in stations:
                continue
            row = segment(train, i, j, origin)
            if row and dt(row["dep"]) > now():
                incoming[via].append(row)
    best = {}
    for train, j in arrivals.get(end, ()):
        stops = train[3]
        for i in range(j):
            via = stops[i][0]
            if not stops[i][2] or via not in incoming:
                continue
            for a in incoming[via]:
                if a["number"] == train[0]:
                    continue
                ready = dt(a["arr"]) + mins(need)
                origin = ready.date() - timedelta(days=stops[i][3] - 1)
                try:
                    if stamp(stops[i], origin, 2) < ready:
                        origin += timedelta(days=1)
                except ValueError:
                    continue
                if origin.weekday() not in train[2]:
                    continue
                b = segment(train, i, j, origin)
                if not b or dt(b["dep"]) - dt(a["arr"]) > mins(2880):
                    continue
                score = (b["arr"], dt(b["dep"]) - ready)
                if via not in best or score < best[via][0]:
                    best[via] = (score, dict(via=via, first=a, second=b))
    return [v[1] for v in sorted(best.values(), key=lambda v: v[0])[:4]]
