"""Run only in an empty disposable PostgreSQL cluster. No hosted connections."""

import json
import os
import sqlite3
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import pg_store
import psycopg
from import_journeys import migrate, records

host = os.environ["PGHOST"]
if not host.startswith("/") or not Path(host, "data", "PG_VERSION").exists():
    raise RuntimeError("Requires a disposable Unix socket cluster")
params = dict(host=host, dbname="postgres", user="postgres")
with psycopg.connect(**params, autocommit=True) as db:
    db.execute(
        "create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key)"
    )
    db.execute(Path("supabase/storage.sql").read_text())

os.environ.update(
    SUPABASE_URL="https://fixture.supabase.co",
    FOGGUARD_STORAGE="supabase",
    RAILRADAR_KEY="",
    SECRET="",
)
import local_accounts as accounts  # noqa: E402
import timetable  # noqa: E402
from engine import mins, now  # noqa: E402


class Storage(unittest.TestCase):
    def setUp(self):
        self.users = []
        with psycopg.connect(**params) as db:
            for _ in range(2):
                user = uuid.uuid4()
                db.execute("insert into auth.users values (%s)", (user,))
                self.users.append(
                    dict(
                        uid=f"sb#{accounts.namespace}#{user}",
                        email="fixture@example.org",
                        role="authenticated",
                    )
                )
        self.a, self.b = self.users
        self.params = dict(params, user="fogguard_runtime", prepare_threshold=None)
        patcher = patch.object(pg_store, "settings", return_value=self.params)
        patcher.start()
        self.addCleanup(patcher.stop)

    def call(self, path, data=None, user=None, status=200):
        code, body = accounts.account(path, json.dumps(data or {}), user or self.a)
        self.assertEqual(code, status)
        return body

    def test_no_storage_fallback(self):
        with (
            patch("pg_store.psycopg.connect", side_effect=psycopg.OperationalError()),
            patch("local_accounts.sqlite3.connect") as sqlite,
        ):
            with self.assertRaises(psycopg.OperationalError):
                self.call("state")
            sqlite.assert_not_called()

    def test_journey_lifecycle(self):
        day = (now() + mins(2880)).date().isoformat()
        pair = timetable.connections("GZB", "AMRO", day, 13, 0)[0]
        p = dict(
            start="GZB",
            via=pair["via"],
            end="AMRO",
            day=day,
            next=pair["second"]["dep"][:10],
            one=pair["first"]["number"],
            two=pair["second"]["number"],
            walk=5,
            change=3,
            access=0,
            requestId=str(uuid.uuid4()),
        )
        row = self.call("save", p)
        self.assertEqual(self.call("save", p), row)
        self.assertEqual(len(self.call("state")["rows"]), 1)
        self.assertEqual(self.call("state", user=self.b)["rows"], [])
        key = dict(id=row["id"], version=1)
        self.call("cancel", key, self.b, 400)
        self.call("save", dict(p, **key, walk=6))
        self.call("cancel", key, status=400)
        self.call("cancel", dict(key, version=2))
        self.call("delete", dict(key, version=3))
        self.assertEqual(self.call("state")["rows"], [])

    def test_rls(self):
        self.call("state")
        with psycopg.connect(**self.params) as db:
            self.assertEqual(
                db.execute("select * from fogguard.records").fetchall(), []
            )
            store = pg_store.scoped(db, self.b["uid"])
            self.assertEqual(store.query({":u": self.a["uid"]})["Items"], [])
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                store.insert(
                    dict(uid=self.a["uid"], id="j#" + str(uuid.uuid4()), version=1)
                )
        for role in ["anon", "authenticated", "service_role"]:
            with psycopg.connect(**params) as db:
                self.assertFalse(
                    db.execute(
                        "select has_schema_privilege(%s,'fogguard','USAGE')", (role,)
                    ).fetchone()[0]
                )

    def test_import(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory, "records.sqlite3")
            with sqlite3.connect(file) as source:
                source.execute("create table records(uid text,id text,body text)")
                for uid in [self.a["uid"], "foreign-project"]:
                    for key in ["profile", "j#" + str(uuid.uuid4())]:
                        item = dict(uid=uid, id=key, version=3)
                        source.execute(
                            "insert into records values(?,?,?)",
                            (uid, key, json.dumps(item)),
                        )
            source.close()
            items = records(file, accounts.project)
            self.assertEqual(len(items), 2)
            with psycopg.connect(**self.params) as db:
                self.assertEqual(migrate(db, items), 2)
                self.assertEqual(migrate(db, items), 0)
            with self.assertRaises(ValueError), psycopg.connect(**self.params) as db:
                migrate(
                    db, [dict(items[0], uid=self.b["uid"]), dict(items[1], version=4)]
                )
            with pg_store.transaction(self.b["uid"]) as store:
                self.assertEqual(store.query({":u": self.b["uid"]})["Items"], [])

    def test_deleted_user(self):
        self.call("state")
        with psycopg.connect(**params) as db:
            db.execute(
                "delete from auth.users where id=%s", (self.a["uid"].split("#")[-1],)
            )
        with pg_store.transaction(self.a["uid"]) as store:
            self.assertEqual(store.query({":u": self.a["uid"]})["Items"], [])


if __name__ == "__main__":
    unittest.main()
