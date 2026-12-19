import unittest
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

import app
import rail
from engine import assess, dt, mins, now


class Boundaries(unittest.TestCase):
    def setUp(self):
        self.p = dict(
            arrival="2030-01-01T18:20:00+00:00",
            departure="2030-01-02T00:35",
            walk=5,
            change=5,
            access=0,
            age=0,
            first=0,
            second=0,
            platforms=True,
        )

    def test_thresholds(self):
        for margin, expected in [
            (15, "Safe"),
            (10, "Safe"),
            (9, "Moderate Risk"),
            (4, "Moderate Risk"),
            (1, "Moderate Risk"),
            (0, "High Risk"),
            (-15, "Missed"),
        ]:
            r = assess(dict(self.p, first=30 - margin))
            self.assertEqual((r["margin"], r["risk"]), (margin, expected))

    def test_freshness(self):
        for age, risk in [
            (10, "Safe"),
            (11, "Safe"),
            (29, "Safe"),
            (30, "Unknown"),
        ]:
            self.assertEqual(assess(dict(self.p, age=age))["risk"], risk)

    def test_uncertainty_boundary(self):
        for extra, expected in [
            (20, "Safe"),
            (21, "Moderate Risk"),
            (29, "Moderate Risk"),
            (30, "High Risk"),
            (31, "High Risk"),
        ]:
            result = assess(dict(self.p, extra=extra))
            self.assertEqual(
                (result["safetyMargin"], result["risk"]), (30 - extra, expected)
            )

    def test_allowances(self):
        r = assess(dict(self.p, walk=10, change=7, access=8, age=6, platforms=False), 4)
        self.assertEqual(
            (r["required"], r["available"], r["margin"], r["spread"]), (30, 45, 15, 12)
        )

    def test_negative_order(self):
        with self.assertRaises(ValueError):
            assess(dict(self.p, departure="2030-01-01T00:30"))

    def test_foreign_subscriber(self):
        sns = MagicMock()
        sns.list_subscriptions_by_topic.return_value = {
            "Subscriptions": [
                dict(Protocol="email", Endpoint=e, SubscriptionArn="arn:x")
                for e in ["owner", "other"]
            ]
        }
        self.assertNotEqual(
            app.subscription(sns, dict(topic="x", email="owner")), "Confirmed"
        )

    def test_date_filter(self):
        r = assess(dict(self.p, first=30))
        with patch("rail.services", return_value=[]) as lookup:
            app.options(dict(via="V", end="E"), r)
            self.assertEqual(lookup.call_count, 1)
            self.assertEqual(r["alternatives"], [])

    def test_bad_auth(self):
        for add in [
            dict(token_use="access"),
            dict(email_verified=False),
            dict(email=""),
        ]:
            claims = dict(
                email="test@example.org", sub="u", token_use="id", email_verified=True
            )
            claims.update(add)
            with patch("app.aws") as aws:
                response = app.handler(
                    dict(
                        rawPath="/state",
                        body="{}",
                        requestContext=dict(authorizer=dict(jwt=dict(claims=claims))),
                    ),
                    None,
                )
                self.assertEqual(response["statusCode"], 401)
                aws.assert_not_called()


class Provider(unittest.TestCase):
    def setUp(self):
        rail.cache.clear()
        rail.credential.cache_clear()
        self.addCleanup(rail.credential.cache_clear)
        self.addCleanup(rail.cache.clear)

    @patch.dict("os.environ", RAILRADAR_KEY="fixture")
    @patch("rail.time.sleep")
    @patch("rail.urlopen")
    def test_rate_and_auth(self, get, sleep):
        for status, wait, count in [
            (429, "1", 2),
            (429, "60", 1),
            (401, "", 1),
            (403, "", 1),
            (503, "", 2),
        ]:
            get.reset_mock()
            get.side_effect = HTTPError("test", status, "", {"Retry-After": wait}, None)
            with self.assertRaises(rail.Unavailable):
                rail.stations("a")
            self.assertEqual(get.call_count, count)

    @patch("rail.get")
    def test_station_schema(self, get):
        for bad in [
            None,
            {},
            [{"code": "A", "name": None}],
            [{"code": "A", "name": ""}],
        ]:
            get.return_value = bad
            with self.assertRaises(rail.Unavailable):
                rail.stations("a")

    @patch("rail.get")
    def test_running(self, get):
        stamp = now() - mins(3)
        train = dict(number="T", origin=stamp.date().isoformat(), arr=stamp.isoformat())
        stop = dict(stationCode="V", isHalt=True, platform="2")
        data = dict(
            trainNumber="T",
            startDate=train["origin"],
            isLive=True,
            status="running",
            lastUpdatedAt=stamp.isoformat(),
            route=[stop],
            delayMinutes=7,
        )
        get.return_value = data
        self.assertEqual(rail.observe(train, "V", True)["delay"], 7)
        stop["actualArrival"] = (stamp + mins(2)).isoformat()
        self.assertTrue(rail.observe(train, "V", True)["actual"])
        for invalid in [
            dict(isLive=False),
            dict(route=[]),
            dict(status="cancelled"),
            dict(lastUpdatedAt="invalid"),
            dict(startDate="wrong"),
        ]:
            get.return_value = {**data, **invalid}
            with self.assertRaises(rail.Unavailable):
                rail.observe(train, "V", True)

    @patch("rail.get")
    def test_route_filter(self, get):
        get.return_value = dict(
            trains=[{"from": {"code": "A"}, "to": {"code": "C"}, "train": {}}]
        )
        self.assertEqual(
            rail.services("A", "B", dt("2030-01-01T10:00").date().isoformat()), []
        )
