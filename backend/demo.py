"""Isolated fictional timetable. Nothing in this module contacts a real service."""

from engine import assess, dt, mins, num, rank, setting


def simulate(p):
    for key in ("start", "via", "end", "one", "two"):
        if not isinstance(p[key], str) or not 1 <= len(p[key].strip()) <= 60:
            raise ValueError(key)
    if (
        len({p[k].strip().casefold() for k in ("start", "via", "end")}) != 3
        or p["one"].strip().casefold() == p["two"].strip().casefold()
    ):
        raise ValueError()
    for key in ("inPlatform", "outPlatform"):
        if not isinstance(p[key], str) or len(p[key]) > 12:
            raise ValueError(key)
    if type(p["missing"]) is not bool:
        raise ValueError()
    clock = dt(p["arrival"]) - mins(10)
    dep = dt(p["departure"])
    values = {
        k: num(p, k)
        for k in (
            "walk",
            "change",
            "access",
            "buffer",
            "extra",
            "first",
            "second",
            "age",
            "age2",
        )
    }
    values.update(
        arrival=p["arrival"],
        departure=p["departure"],
        inPlatform=p["inPlatform"],
        outPlatform=p["outPlatform"],
    )
    age = max(values["age"], values.pop("age2"))
    values.update(age=None if p["missing"] else age)
    r = assess(values)
    r.update(
        source="Fictional timetable",
        clock=clock.isoformat(),
        staleAfter=setting("STALE", 30),
        freshFor=setting("FRESH", 10),
        significant=setting("SIGNIFICANT_DELAY", 15),
        cooldown=setting("COOLDOWN", 30),
        alternatives=[],
    )
    if r["alert"]:
        rows = []
        for number, name, offset, duration in [
            ("FG-X", "Dawn Shuttle", 8, 105),
            ("FG-Y", "Orchard Express", 42, 99),
            ("FG-Z", "Valley Limited", 95, 86),
        ]:
            start = dep + mins(offset)
            rows.append(
                dict(
                    number=number,
                    name=name,
                    start=p["via"],
                    end=p["end"],
                    dep=start.isoformat(),
                    arr=(start + mins(duration)).isoformat(),
                )
            )
        r["alternatives"] = rank(
            rows, r, p["two"], clock, start=p["via"], end=p["end"], earliest=True
        )
    return r
