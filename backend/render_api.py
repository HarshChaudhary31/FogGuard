"""Gunicorn WSGI entry point. Only explicitly listed API actions are exposed."""

import json
import os
import re
from pathlib import Path

os.umask(0o077)
origin = os.environ["FRONTEND_ORIGIN"]
if not re.fullmatch(r"https://[a-zA-Z0-9.-]+", origin):
    raise RuntimeError(
        "FRONTEND_ORIGIN must be one HTTPS origin without a trailing slash"
    )
if not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", os.environ["SUPABASE_URL"]):
    raise RuntimeError("Expected a Supabase project URL")
if not re.fullmatch(
    r"sb_publishable_[a-zA-Z0-9_-]+", os.environ["SUPABASE_PUBLIC_KEY"]
):
    raise RuntimeError("Use the Supabase publishable key")
if os.getenv("FOGGUARD_STORAGE") == "supabase":
    from pg_store import settings

    settings()
elif os.getenv("FOGGUARD_DATA_DIR") and not os.getenv("RENDER"):
    directory = Path(os.environ["FOGGUARD_DATA_DIR"])
    if not directory.is_absolute() or not directory.is_dir():
        raise RuntimeError("Check local test directory")
else:
    raise RuntimeError("Render requires FOGGUARD_STORAGE=supabase")

import local_accounts as accounts  # noqa: E402 - validate storage before opening it
from app import guest  # noqa: E402 - timetable mode is set by the adapter

PUBLIC = {"rail", "simulate"}
PRIVATE = {"state", "save", "cancel", "delete", "alerts", "stations", "trains"}


def application(env, start_response):
    headers = [
        ("Vary", "Origin"),
        ("Cache-Control", "no-store"),
        ("X-Content-Type-Options", "nosniff"),
        ("Content-Type", "application/json"),
    ]

    def reply(code, data):
        from http import HTTPStatus

        body = json.dumps(data).encode() if code != 204 else b""
        start_response(
            f"{code} {HTTPStatus(code).phrase}",
            headers + [("Content-Length", str(len(body)))],
        )
        return [body]

    method, path = env["REQUEST_METHOD"], env["PATH_INFO"]
    if "HTTP_ORIGIN" in env:
        if env["HTTP_ORIGIN"] != origin:
            return reply(403, {"error": "origin"})
        headers.append(("Access-Control-Allow-Origin", origin))
    if method == "GET" and path == "/health":
        return reply(200, {"ok": True})
    action = path.removeprefix("/api/")
    if not path.startswith("/api/") or action not in PUBLIC | PRIVATE:
        return reply(404, {"error": "invalid"})
    if method == "OPTIONS":
        headers.extend(
            [
                ("Access-Control-Allow-Methods", "POST"),
                ("Access-Control-Allow-Headers", "Content-Type, Authorization"),
                ("Access-Control-Max-Age", "600"),
            ]
        )
        return reply(204, None)
    if method != "POST":
        return reply(405, {"error": "invalid"})
    if env.get("CONTENT_TYPE", "").split(";")[0].strip().lower() != "application/json":
        return reply(415, {"error": "invalid"})
    try:
        length = int(env.get("CONTENT_LENGTH") or "0")
        if not 0 < length <= 8192:
            return reply(413, {"error": "invalid"})
        payload = env["wsgi.input"].read(length).decode()
        if action in PUBLIC:
            result = guest({"rawPath": "/" + action, "body": payload}, None)
            return reply(result["statusCode"], json.loads(result["body"]))
        claims = accounts.identity(env.get("HTTP_AUTHORIZATION", ""))
        if action == "alerts":
            return reply(503, {"error": "localAlerts"})
        return reply(*accounts.account(action, payload, claims))
    except PermissionError:
        return reply(401, {"error": "auth"})
    except ValueError:
        return reply(400, {"error": "invalid"})
    except Exception:
        return reply(503, {"error": "failed"})
