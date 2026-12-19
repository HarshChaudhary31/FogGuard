"""Offline SQLite inspection by default. Write only with --apply."""

import argparse
import hashlib
import json
import os
import sqlite3
import uuid
from contextlib import closing
from pathlib import Path


def records(file, project):
    prefix = (
        "sb#"
        + hashlib.sha256((project.rstrip("/") + "/auth/v1").encode()).hexdigest()[:24]
        + "#"
    )
    items = []
    with closing(
        sqlite3.connect(file.resolve().as_uri() + "?mode=ro", uri=True)
    ) as source:
        for uid, key, raw in source.execute(
            "select uid,id,body from records order by uid,id"
        ):
            if not uid.startswith(prefix):
                continue
            item = json.loads(raw)
            if (
                uid != prefix + str(uuid.UUID(uid[len(prefix) :]))
                or item.get("uid") != uid
                or item.get("id") != key
                or not (key == "profile" or key.startswith("j#"))
            ):
                raise ValueError("Unexpected record or ownership mismatch")
            items.append(item)
    return items


def migrate(db, items):
    from pg_store import scoped

    inserted = 0
    for item in items:
        store = scoped(db, item["uid"])
        old = store.get_item(item).get("Item")
        if old is None:
            store.insert(item)
            inserted += 1
        elif old != item:
            raise ValueError("Existing record differs. Entire import rolled back.")
    return inserted


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("file", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    try:
        items = records(args.file, os.environ["SUPABASE_URL"])
        print(
            "Matching profiles:",
            sum(x["id"] == "profile" for x in items),
            "journeys:",
            sum(x["id"] != "profile" for x in items),
        )
        if args.apply:
            import psycopg
            from pg_store import settings

            with psycopg.connect(**settings()) as db:
                count = migrate(db, items)
            print("Inserted:", count)
        else:
            print("Dry run. No database connection or writes.")
    except Exception:
        raise SystemExit(
            "Import failed. Check ownership, project, schema, connection and conflicting records. No partial import."
        ) from None
