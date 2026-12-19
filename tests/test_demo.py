import json
from unittest import TestCase
from unittest.mock import patch

import app
from demo import simulate


class Simulator(TestCase):
    def setUp(self):
        self.p = dict(
            demo=True,
            one="A",
            two="B",
            start="West",
            via="Central",
            end="East",
            arrival="2031-01-01T23:45",
            departure="2031-01-02T00:30",
            first=0,
            second=0,
            age=2,
            age2=2,
            walk=5,
            change=7,
            access=0,
            buffer=5,
            extra=0,
            inPlatform="1",
            outPlatform="3",
            missing=False,
        )

    def test_scenarios(self):
        for changes, result in [
            ({}, "Safe"),
            ({"first": 19}, "Moderate Risk"),
            ({"first": 50}, "Missed"),
            ({"missing": True}, "Unknown"),
            ({"age2": 40}, "Unknown"),
            ({"change": 15, "first": 19}, "High Risk"),
            ({"first": 32}, "High Risk"),
        ]:
            r = simulate(dict(self.p, **changes))
            self.assertEqual(r["risk"], result)
            if result != "Unknown":
                self.assertEqual(
                    r["safetyMargin"],
                    r["available"] - r["transfer"] - r["buffer"] - r["spread"],
                )

    def test_platforms_and_delays(self):
        r = simulate(dict(self.p, first=32))
        self.assertLess(r["safetyMargin"], 0)
        self.assertEqual(
            simulate(dict(self.p, first=32, outPlatform="1"))["safetyMargin"],
            r["safetyMargin"] + 7,
        )
        self.assertEqual(
            simulate(dict(self.p, first=32, second=20, extra=5))["safetyMargin"],
            r["safetyMargin"] + 15,
        )
        self.assertFalse(simulate(dict(self.p, inPlatform=""))["known"])

    @patch("rail.services", side_effect=AssertionError("provider called"))
    def test_guest_isolation(self, provider):
        for delay, count in [(50, 2), (300, 0)]:
            response = app.guest({"body": json.dumps(dict(self.p, first=delay))}, None)
            self.assertEqual(response["statusCode"], 200)
            rows = json.loads(response["body"])["alternatives"]
            self.assertEqual(len(rows), count)
            self.assertTrue(
                all(
                    x["slack"] >= 0 and x["start"] == "Central" and x["end"] == "East"
                    for x in rows
                )
            )
        provider.assert_not_called()

    def test_invalid(self):
        for change in [
            dict(age=-1),
            dict(first=True),
            dict(two="a"),
            dict(end="west"),
            dict(departure="2031-01-01T23:40"),
            dict(missing=1),
            dict(buffer=-2),
        ]:
            self.assertEqual(
                app.guest({"body": json.dumps(dict(self.p, **change))}, None)[
                    "statusCode"
                ],
                400,
            )
