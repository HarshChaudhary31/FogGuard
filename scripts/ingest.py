"""Refresh FogGuard's MIT-licensed Indian-Railway-Data snapshot."""

import argparse
import gzip
import json
import re
import urllib.request
from datetime import date
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("revision")
p.add_argument("--directory", type=Path)
p.add_argument("--source-date", type=date.fromisoformat, required=True)
args = p.parse_args()
if not re.fullmatch("[0-9a-f]{40}", args.revision):
    p.error("Expected a commit SHA")


def fetch(name):
    if args.directory:
        return json.loads((args.directory / name).read_text())
    with urllib.request.urlopen(
        f"https://raw.githubusercontent.com/prasenjit-27/Indian-Railway-Data/{args.revision}/{name}",
        timeout=120,
    ) as f:
        return json.load(f)


stations = {}
for x in fetch("stations.json"):
    c = x["coordinates"]
    stations[x["code"]] = [
        x["name"],
        c["latitude"],
        c["longitude"],
        x["address"],
        x["state"],
    ]
trains = []
for x in fetch("trains.json"):
    stops = []
    for s in x["completeOrderedRoute"]:
        if not (s["arrivalTime"] or s["departureTime"]) or not s["journeyDay"]:
            continue
        stops.append(
            [
                s["stationCode"],
                s["arrivalTime"],
                s["departureTime"],
                int(s["journeyDay"]),
                s["distance"],
            ]
        )
    days = [
        i
        for i, k in enumerate("MON TUE WED THU FRI SAT SUN".split())
        if x["runningDays"].get(k)
    ]
    if len(stops) > 1 and days:
        trains.append(
            [
                x["trainNumber"],
                x["trainName"],
                days,
                stops,
                x["type"],
                x["overallDistanceKm"],
            ]
        )
if not trains or not stations:
    raise ValueError("Empty snapshot")
dest = Path(__file__).resolve().parents[1] / "backend" / "india.json.gz"
tmp = dest.with_suffix(".tmp")
with gzip.open(tmp, "wt") as f:
    json.dump(
        [stations, trains, args.revision, args.source_date.isoformat()],
        f,
        separators=(",", ":"),
    )
tmp.replace(dest)
print(len(stations), "stations,", len(trains), "services")
