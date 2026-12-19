"""Run separately so timetable and Supabase test settings never leak to other suites."""

import io
import json
import os
import tempfile
import unittest
import uuid
from unittest.mock import patch

disk = tempfile.TemporaryDirectory()
os.environ.update(
    FRONTEND_ORIGIN="https://planner.example.org",
    SUPABASE_URL="https://fixture.supabase.co",
    SUPABASE_PUBLIC_KEY="sb_publishable_fixture",
    FOGGUARD_DATA_DIR=disk.name,
    RAILRADAR_KEY="",
    SECRET="",
)
import render_api as api  # noqa: E402 - initialize isolated settings first
import timetable  # noqa: E402
from engine import mins, now  # noqa: E402


class Render(unittest.TestCase):
    def request(self, path, data=None, status=200, method="POST", **extra):
        payload = json.dumps(data or {}).encode()
        env = dict(
            PATH_INFO="/api/" + path,
            REQUEST_METHOD=method,
            CONTENT_TYPE="application/json",
            CONTENT_LENGTH=str(len(payload)),
            HTTP_ORIGIN=api.origin,
            **{"wsgi.input": io.BytesIO(payload)},
        )
        env.update(extra)
        headers = {}

        def start(code, values):
            self.assertEqual(int(code[:3]), status)
            headers.update(values)

        body = b"".join(api.application(env, start))
        self.assertEqual(
            headers.get("Access-Control-Allow-Origin"),
            None if status == 403 else api.origin,
        )
        return json.loads(body) if body else None

    def test_boundary(self):
        self.request("state", method="OPTIONS", status=204)
        self.request("state", HTTP_ORIGIN=api.origin + ".invalid", status=403)
        self.request("state", {"uid": "sb#fake", "source": "aws.events"}, 401)
        self.request("save", status=401)
        self.request("rail", status=413, CONTENT_LENGTH="10000")
        self.request("simulate", status=415, CONTENT_TYPE="text/plain")
        self.request("private/rail", status=404)
        self.assertFalse(self.request("rail", {"op": "config"})["liveEnabled"])

    @patch("local_accounts.build_opener")
    def test_identity(self, opener):
        user = dict(
            id=str(uuid.uuid4()),
            role="authenticated",
            aud="authenticated",
            email="user@example.org",
        )
        for confirmed, status in [(None, 401), ("2026-01-01", 200)]:
            opener.return_value.open.return_value.__enter__.return_value = io.BytesIO(
                json.dumps(dict(user, email_confirmed_at=confirmed)).encode()
            )
            self.request("state", status=status, HTTP_AUTHORIZATION="Bearer fixture")

    @patch("local_accounts.identity")
    def test_ownership(self, identity):
        def claim():
            return dict(
                uid="sb#" + str(uuid.uuid4()),
                role="authenticated",
                email="user@example.org",
            )

        first = claim()
        identity.return_value = first
        day = (now() + mins(2880)).date().isoformat()
        pair = timetable.connections("GZB", "AMRO", day, 13, 0)[0]
        payload = dict(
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
        row = self.request("save", payload)
        self.assertEqual(self.request("save", payload)["id"], row["id"])
        self.assertEqual(len(self.request("state")["rows"]), 1)
        key = dict(id=row["id"], version=row["version"])
        identity.return_value = claim()
        self.assertEqual(self.request("state")["rows"], [])
        self.request("cancel", key, 400)
        identity.return_value = first
        self.request("cancel", key)
        key["version"] += 1
        self.request("delete", key)
        self.assertEqual(self.request("state")["rows"], [])


if __name__ == "__main__":
    unittest.main()
