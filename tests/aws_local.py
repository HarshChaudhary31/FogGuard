"""Standalone integration tests. No external AWS or rail network calls."""

import json
import os
import unittest
import uuid
from unittest.mock import MagicMock, patch

import app
import boto3
from engine import mins, now
from moto import mock_aws


@mock_aws
@patch.dict(
    os.environ, TABLE="Journeys", AWS_DEFAULT_REGION="ap-south-1", PREFIX="fg-test-"
)
class Local(unittest.TestCase):
    def create(self):
        self.db = boto3.resource("dynamodb").create_table(
            TableName="Journeys",
            BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[
                dict(AttributeName=k, AttributeType="N" if k == "due" else "S")
                for k in ("uid", "id", "phase", "due")
            ],
            KeySchema=self.schema("uid", "id"),
            GlobalSecondaryIndexes=[
                dict(
                    IndexName="Due",
                    KeySchema=self.schema("phase", "due"),
                    Projection=dict(ProjectionType="ALL"),
                )
            ],
        )
        d = now().replace(second=0, microsecond=0)
        self.d = d
        self.p = dict(
            requestId=str(uuid.uuid4()),
            start="A",
            via="B",
            end="C",
            one="T1",
            two="T2",
            day=(d + mins(15)).date().isoformat(),
            next=(d + mins(70)).date().isoformat(),
            walk=5,
            change=5,
            access=0,
        )
        self.trains = [
            dict(
                number="T" + str(i + 1),
                name="Test",
                dep=(d + mins(start)).isoformat(),
                arr=(d + mins(end)).isoformat(),
                origin=d.date().isoformat(),
            )
            for i, (start, end) in enumerate([(15, 45), (70, 90), (100, 150)])
        ]

    def schema(self, a, b):
        return [
            dict(AttributeName=a, KeyType="HASH"),
            dict(AttributeName=b, KeyType="RANGE"),
        ]

    def call(self, action, p=None, user="a", status=200):
        claims = dict(
            uid="sb#" + user, email=user + "@example.org", role="authenticated"
        )
        result = app.handler(
            dict(
                rawPath="/" + action,
                body=json.dumps(p or {}),
                requestContext={"authorizer": {"lambda": claims}},
            ),
            None,
        )
        self.assertEqual(result["statusCode"], status, result)
        return json.loads(result["body"])

    @patch("rail.services")
    def test_direct(self, schedules):
        self.create()
        schedules.return_value = self.trains
        row = self.call("save", dict(self.p, direct=True))
        self.assertNotIn("second", row)
        self.assertFalse(self.call("state", user="b")["rows"])
        self.call("cancel", row)
        self.assertEqual(self.call("state")["rows"][0]["phase"], "cancelled")

    @patch("rail.services")
    def test_lifecycle(self, schedules):
        self.create()
        schedules.return_value = self.trains
        row = self.call("save", self.p)
        self.assertEqual(self.call("save", self.p), row)
        self.assertEqual(len(self.call("state")["rows"]), 1)
        self.assertFalse(self.call("state", user="b")["rows"])
        self.call("delete", row, status=400)
        self.call("cancel", row, user="b", status=400)
        edit = self.call(
            "save", dict(self.p, id=row["id"], version=row["version"], access=2)
        )
        self.assertEqual(edit["p"]["access"], 2)
        self.call("cancel", row, status=400)
        self.call("cancel", edit)
        self.assertEqual(self.call("state")["rows"][0]["phase"], "cancelled")
        with patch("app.monitor") as check:
            app.tick(MagicMock(get_remaining_time_in_millis=lambda: 90000))
            check.assert_not_called()
        archived = self.call("state")["rows"][0]
        self.call("delete", archived, user="b", status=400)
        self.call("delete", archived)
        self.assertEqual(self.call("state")["rows"], [])

    @patch("rail.services")
    def test_invalid(self, schedules):
        self.create()
        schedules.return_value = self.trains
        for delta in [
            dict(start="B"),
            dict(one="x"),
            dict(two="T1"),
            dict(day="2001-01-01"),
            dict(change=60),
            dict(one="T2", two="T1"),
            dict(walk=-1),
            dict(access=""),
        ]:
            self.call("save", {**self.p, **delta}, status=400)

    @patch("rail.observe")
    @patch("rail.services")
    def test_worker(self, schedules, obs):
        self.create()
        schedules.return_value = self.trains
        self.call("save", self.p)
        self.call("alerts", dict(enable=True))
        self.assertEqual(self.call("state")["subscription"], "Confirmed")
        obs.side_effect = lambda train, via, incoming: dict(
            stamp=self.d.isoformat(),
            delay=15 if incoming else 0,
            platform="1",
            actual=False,
            status="running",
        )
        ctx = MagicMock(get_remaining_time_in_millis=lambda: 90000)
        for _ in range(2):
            app.handler(dict(source="aws.events"), ctx)
        self.assertEqual(obs.call_count, 2)
        rows = self.call("state")["rows"]
        self.assertEqual(len(rows), 2, rows)
        self.assertEqual(
            next(r for r in rows if "message" in r)["delivery"], "Submitted"
        )
        j = next(r for r in rows if "p" in r)
        self.assertEqual(j["report"]["risk"], "High Risk")
        self.assertEqual(j["report"]["alternatives"][0]["number"], "T3")
        snapshots = list(
            app.pages(
                self.db,
                KeyConditionExpression="uid = :u",
                ExpressionAttributeValues={":u": "obs#sb#a"},
            )
        )
        self.assertGreater(snapshots[0]["expires"], app.stamp())
        self.call("alerts", dict(enable=False))
        self.assertEqual(self.call("state")["subscription"], "Off")
        self.assertFalse(self.call("state", user="b")["rows"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
