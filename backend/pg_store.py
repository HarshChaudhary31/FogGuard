"""Supabase transaction pooler. Each transaction belongs to one verified principal."""

import os
import re
from contextlib import contextmanager
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb


def settings():
    project = os.environ["SUPABASE_URL"].rstrip("/")
    if not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", project):
        raise RuntimeError("Invalid Supabase project URL")
    ref = project.removeprefix("https://").split(".")[0]
    host = os.environ["FOGGUARD_POOLER_HOST"]
    password = os.environ["FOGGUARD_DB_PASSWORD"]
    if not re.fullmatch(r"[a-z0-9-]+\.pooler\.supabase\.com", host) or not password:
        raise RuntimeError(
            "Check the Supabase shared pooler host and application password"
        )
    return dict(
        host=host,
        port=6543,
        dbname="postgres",
        user="fogguard_runtime." + ref,
        password=password,
        sslmode="verify-full",
        sslrootcert=str(Path(__file__).with_name("supabase-ca.crt")),
        connect_timeout=8,
        prepare_threshold=None,
    )


class Postgres:
    def __init__(self, db, uid):
        self.db = db
        self.uid = uid

    def get_item(self, Key, **kwargs):
        row = self.db.execute(
            "select body from fogguard.records where uid=%s and id=%s",
            (Key["uid"], Key["id"]),
        ).fetchone()
        return {"Item": row[0]} if row else {}

    def query(self, ExpressionAttributeValues, **kwargs):
        rows = self.db.execute(
            "select body from fogguard.records where uid=%s",
            (ExpressionAttributeValues[":u"],),
        )
        return {"Items": [row[0] for row in rows]}

    def put_item(self, Item, **kwargs):
        if Item["version"] == 1:
            self.insert(Item)
            return
        result = self.db.execute(
            "update fogguard.records set body=%s where uid=%s and id=%s and (body->>'version')::int=%s",
            (Jsonb(Item), Item["uid"], Item["id"], Item["version"] - 1),
        )
        if result.rowcount != 1:
            raise ValueError("Version conflict")

    def insert(self, item):
        self.db.execute(
            "insert into fogguard.records(uid,id,body) values (%s,%s,%s)",
            (item["uid"], item["id"], Jsonb(item)),
        )

    def delete_item(self, Key, ExpressionAttributeValues, **kwargs):
        result = self.db.execute(
            "delete from fogguard.records where uid=%s and id=%s and (body->>'version')::int=%s and body->>'phase'=%s",
            (
                Key["uid"],
                Key["id"],
                ExpressionAttributeValues[":v"],
                ExpressionAttributeValues[":p"],
            ),
        )
        if result.rowcount != 1:
            raise ValueError("Version conflict")


def scoped(db, uid):
    db.execute("set local lock_timeout = '5s'")
    db.execute("set local statement_timeout = '10s'")
    db.execute("select set_config('fogguard.uid',%s,true)", (uid,))
    db.execute("select pg_advisory_xact_lock(hashtextextended(%s,0))", (uid,))
    return Postgres(db, uid)


@contextmanager
def transaction(uid):
    with psycopg.connect(**settings()) as db:
        yield scoped(db, uid)
