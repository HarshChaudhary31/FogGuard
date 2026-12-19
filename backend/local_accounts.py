"""Shared Supabase identity and PostgreSQL or local SQLite adapter, with a loopback-only development server."""

import hashlib
import json
import os
import sqlite3
import ssl
import uuid
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, HTTPSHandler, Request, build_opener

os.environ["FOGGUARD_TIMETABLE"] = "1"
os.environ.setdefault("WEATHER_RISK", "1")
if os.path.isfile("/etc/ssl/cert.pem"):
    os.environ.setdefault("SSL_CERT_FILE", "/etc/ssl/cert.pem")
from concurrent.futures import ThreadPoolExecutor

import app
import rail
from engine import assess, dt, mins, now

project = os.environ["SUPABASE_URL"].rstrip("/")
issuer = project + "/auth/v1"
namespace = hashlib.sha256(issuer.encode()).hexdigest()[:24]
storage = Path(
    os.getenv("FOGGUARD_DATA_DIR")
    or Path.home() / "Library" / "Application Support" / "FogGuard"
)

tls = ssl.create_default_context()
if not tls.get_ca_certs() and Path("/etc/ssl/cert.pem").exists():
    tls.load_verify_locations("/etc/ssl/cert.pem")
    os.environ.setdefault("SSL_CERT_FILE", "/etc/ssl/cert.pem")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def identity(header):
    parts = header.split()
    if len(parts) != 2 or parts[0].lower() != "bearer" or len(header) > 12000:
        raise PermissionError()
    req = Request(
        issuer + "/user",
        headers={"Authorization": header, "apikey": os.environ["SUPABASE_PUBLIC_KEY"]},
    )
    try:
        with build_opener(NoRedirect(), HTTPSHandler(context=tls)).open(
            req, timeout=8
        ) as response:
            user = json.load(response)
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise PermissionError() from exc
        raise
    if (
        user.get("role") != "authenticated"
        or user.get("is_anonymous")
        or not user.get("email_confirmed_at")
        or not user.get("email")
        or user.get("aud") != "authenticated"
    ):
        raise PermissionError()
    return dict(
        uid="sb#" + namespace + "#" + str(uuid.UUID(user["id"])),
        email=user["email"],
        role="authenticated",
    )


class Store:
    def __init__(self, db):
        self.db = db

    def get_item(self, Key, **kwargs):
        row = self.db.execute(
            "SELECT body FROM records WHERE uid=? AND id=?", (Key["uid"], Key["id"])
        ).fetchone()
        return {"Item": json.loads(row[0])} if row else {}

    def query(self, ExpressionAttributeValues, **kwargs):
        rows = self.db.execute(
            "SELECT body FROM records WHERE uid=?", (ExpressionAttributeValues[":u"],)
        )
        return {"Items": [json.loads(row[0]) for row in rows]}

    def put_item(self, Item, **kwargs):
        old = self.get_item(Item).get("Item", {})
        if old.get("version", 0) != Item["version"] - 1:
            raise ValueError()
        self.db.execute(
            "INSERT OR REPLACE INTO records VALUES(?,?,?)",
            (Item["uid"], Item["id"], json.dumps(Item)),
        )

    def delete_item(self, Key, ExpressionAttributeValues, **kwargs):
        old = self.get_item(Key)["Item"]
        if (
            old["version"] != ExpressionAttributeValues[":v"]
            or old["phase"] != ExpressionAttributeValues[":p"]
        ):
            raise ValueError()
        self.db.execute(
            "DELETE FROM records WHERE uid=? AND id=?", (Key["uid"], Key["id"])
        )


def running(item):
    train, via, arrival = item
    try:
        observation = rail.observe(train, via, arrival)
        return observation
    except rail.Unavailable:
        pass
    return None


def refresh(rows):
    for row in rows:
        if row.get("phase") != "active":
            continue
        if row["p"].get("direct"):
            if dt(row["first"]["arr"]) <= now():
                row["phase"] = "completed"
            continue
        row["liveEnabled"] = bool(os.getenv("RAILRADAR_KEY"))
        if not row["liveEnabled"] or now() < dt(row["first"]["dep"]) - mins(60):
            continue
        if now() > dt(row["second"]["arr"]) + mins(360):
            continue
        p = row["p"]
        with ThreadPoolExecutor(2) as pool:
            a, b = pool.map(
                running, [(row[k], p["via"], k == "first") for k in ("first", "second")]
            )
        row["running"] = [a, b]
        if not a or not b:
            row["report"] = dict(
                assess(
                    dict(
                        p,
                        arrival=row["first"]["arr"],
                        departure=row["second"]["dep"],
                        first=None,
                    )
                ),
                assessed=now().isoformat(),
            )
            continue
        oldest = min(dt(a["stamp"]), dt(b["stamp"]))
        context = dict(
            p,
            arrival=row["first"]["arr"],
            departure=row["second"]["dep"],
            first=a["delay"],
            second=b["delay"],
            age=int((now() - oldest).total_seconds() // 60),
            inPlatform=a["platform"],
            outPlatform=b["platform"],
        )
        app.weather_context(p["via"], context)
        report = assess(context)
        if b["actual"] or (
            not a["actual"] and dt(report["arrival"]) < now() - mins(10)
        ):
            report.update(risk="Unknown", reason="missing", alert=False)
        app.options(p, report)
        row["report"] = dict(
            report,
            observations=[a, b],
            first=a["delay"],
            second=b["delay"],
            assessed=now().isoformat(),
            expiresAt=(oldest + mins(int(os.getenv("STALE", "30")))).isoformat(),
        )


@contextmanager
def sqlite_transaction(uid):
    storage.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(storage / "journeys.sqlite3")
    try:
        with db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS records(uid TEXT,id TEXT,body TEXT,PRIMARY KEY(uid,id))"
            )
            db.execute("BEGIN IMMEDIATE")
            yield Store(db)
    finally:
        db.close()


def account(path, payload, claims):
    event = dict(
        rawPath="/api/" + path,
        body=payload,
        requestContext={"authorizer": {"lambda": claims}},
    )
    factory = sqlite_transaction
    if os.getenv("FOGGUARD_STORAGE") == "supabase":
        from pg_store import transaction

        factory = transaction
    with factory(claims["uid"]) as store:
        if path == "state":
            for row in store.query(ExpressionAttributeValues={":u": claims["uid"]})[
                "Items"
            ]:
                if row.get("phase") != "active":
                    continue
                end = (
                    dt(row["first"]["arr"])
                    if row["p"].get("direct")
                    else dt(row["second"]["arr"]) + mins(360)
                )
                if now() >= end:
                    row.update(phase="completed")
                    row.pop("due", None)
                    app.save(store, row, row["version"])
        result = app.handler(event, None, services=(store, None))
        if result["statusCode"] != 200:
            store.db.rollback()
    body = json.loads(result["body"])
    if path == "state" and result["statusCode"] == 200:
        body["emailAlertsAvailable"] = False
        refresh(body["rows"])
    return result["statusCode"], body


class Server(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            claims = identity(self.headers.get("Authorization", ""))
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError()
            path = self.path.removeprefix("/api/")
            if path == "alerts":
                return self.reply(503, {"error": "localAlerts"})
            if path not in ("state", "save", "cancel", "delete", "stations", "trains"):
                raise ValueError()
            self.reply(*account(path, self.rfile.read(length).decode(), claims))
        except PermissionError:
            self.reply(401, {"error": "auth"})
        except ValueError:
            self.reply(400, {"error": "invalid"})
        except Exception:
            self.reply(503, {"error": "failed"})

    def reply(self, status, body):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())


if __name__ == "__main__":
    os.umask(0o077)
    ThreadingHTTPServer(("127.0.0.1", 8788), Server).serve_forever()
