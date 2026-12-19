import json
import unittest
from unittest.mock import MagicMock, patch

import app
import rail
from engine import assess, dt, mins, now, rank


class Flow(unittest.TestCase):
    def setUp(self):
        self.p = dict(
            arrival="2031-12-12T23:50",
            departure="2031-12-13T00:35",
            walk=5,
            change=5,
            access=0,
            first=0,
            second=0,
            age=0,
            platforms=True,
        )

    def test_overnight_safe(self):
        r = assess(self.p)
        self.assertEqual((r["risk"], r["margin"]), ("Safe", 30))

    def test_moderate(self):
        self.assertEqual(assess(dict(self.p, first=21))["risk"], "Moderate Risk")

    def test_high(self):
        self.assertEqual(assess(dict(self.p, first=31))["risk"], "High Risk")

    def test_missed(self):
        self.assertEqual(assess(dict(self.p, first=46))["risk"], "Missed")

    def test_connecting_delay(self):
        self.assertEqual(assess(dict(self.p, first=46, second=46))["risk"], "Safe")

    def test_access(self):
        self.assertEqual(assess(dict(self.p, access=30))["risk"], "High Risk")

    def test_platforms(self):
        self.assertEqual(assess(dict(self.p, platforms=False))["confidence"], "Limited")

    def test_missing(self):
        self.assertEqual(assess(dict(self.p, first=None))["risk"], "Unknown")

    def test_stale(self):
        self.assertEqual(assess(dict(self.p, age=40))["risk"], "Unknown")

    def test_trend(self):
        self.assertEqual(assess(self.p, 30)["risk"], "High Risk")

    def test_alternatives(self):
        rows = [
            dict(number=str(i), dep="2031-12-13T00:" + d, arr="2031-12-13T01:" + a)
            for i, (d, a) in enumerate(
                [("02", "20"), ("15", "15"), ("10", "30"), ("12", "20"), ("06", "25")]
            )
        ]
        self.assertEqual(
            [
                x["number"]
                for x in rank(rows, assess(self.p), "1", dt("2031-12-13T00:08"))
            ],
            ["3", "2"],
        )

    def test_no_auth(self):
        for action in ["state", "save", "cancel", "alerts", "stations", "trains"]:
            self.assertEqual(
                app.handler({"rawPath": "/" + action, "body": "{}"}, None)[
                    "statusCode"
                ],
                401,
            )

    @patch("app.options")
    def test_planner_warning_without_waiting_for_alternatives(self, options):
        payload = dict(self.p, extra=23, assessmentOnly=True)
        result = app.guest(dict(body=json.dumps(payload)), None)
        self.assertEqual(result["statusCode"], 200)
        report = json.loads(result["body"])
        self.assertEqual((report["safetyMargin"], report["risk"]), (7, "Moderate Risk"))
        options.assert_not_called()

    def test_guest(self):
        r = app.guest(dict(body=json.dumps(self.p)), None)
        self.assertEqual(json.loads(r["body"])["margin"], 30)

    def test_invalid(self):
        self.assertEqual(
            app.guest(dict(body=json.dumps(dict(self.p, walk=-1))), None)["statusCode"],
            400,
        )

    def test_duplicate(self):
        r = assess(dict(self.p, first=30))
        self.assertTrue(app.escalate({}, r))
        self.assertFalse(app.escalate({"sent": r["risk"]}, r))
        self.assertTrue(
            app.escalate({"sent": "Moderate Risk", "last": app.stamp()}, r)
        )

    @patch("rail.urlopen", side_effect=TimeoutError)
    @patch.dict("os.environ", RAILRADAR_KEY="test")
    @patch("rail.time.sleep")
    def test_outage(self, sleep, request):
        with self.assertRaises(rail.Unavailable):
            rail.stations("ABC")
        self.assertEqual(request.call_count, 2)

    @patch(
        "rail.get",
        return_value={
            "trains": [
                {
                    "train": {"number": "T", "name": "Test"},
                    "from": {"code": "A", "departure": "23:59", "day": 2},
                    "to": {"code": "B", "arrival": "00:30", "day": 3},
                }
            ]
        },
    )
    def test_origin_day(self, get):
        x = rail.services("A", "B", "2030-12-01")[0]
        self.assertEqual(x["origin"], "2030-11-30")
        self.assertTrue(x["arr"].startswith("2030-12-02"))

    @patch("rail.observe", side_effect=rail.Unavailable)
    def test_monitor_outage(self, observe):
        db = MagicMock()
        row = dict(
            uid="a",
            id="j#b",
            p=dict(self.p, via="XX"),
            version=1,
            first=dict(arr=(now() + mins(20)).isoformat()),
            second=dict(
                dep=(now() + mins(70)).isoformat(), arr=(now() + mins(100)).isoformat()
            ),
        )
        sns = MagicMock()
        app.monitor(db, sns, row)
        self.assertEqual(row["report"]["risk"], "Unknown")
        sns.publish.assert_not_called()

    @patch("app.aws")
    def test_ownership(self, aws):
        db = MagicMock()
        aws.return_value = db, None
        db.get_item.side_effect = [{"Item": {"email": "a"}}, {}]
        with self.assertRaises(ValueError):
            app.private("owner", "a", "cancel", {"uid": "other", "id": "j#x"})
        self.assertEqual(db.get_item.call_args.kwargs["Key"]["uid"], "owner")
        db.put_item.assert_not_called()
