from unittest import TestCase
from unittest.mock import patch

import app
import network
import rail
import timetable as tt
from engine import assess, dt, mins, now, rank


class Railway(TestCase):
    def test_index(self):
        self.assertEqual(tt.search("GZB")[0]["code"], "GZB")
        x = tt.search("Express", True)[0]
        self.assertEqual(tt.search(x["code"], True)[0]["code"], x["code"])

    def test_pairs(self):
        day = (now() + mins(2880)).date().isoformat()
        for a, b in [("GZB", "HPU"), ("HPU", "AMRO"), ("MAS", "SBC")]:
            services = tt.services(a, b, day)
            self.assertTrue(services)
            for s in services:
                self.assertEqual(s["dep"][:10], day)
                self.assertGreater(dt(s["arr"]), dt(s["dep"]))
                self.assertTrue(tt.route(s["number"], s["origin"])["scheduled"])

    def test_suggestions(self):
        day = (now() + mins(2880)).date().isoformat()
        choices = tt.connections("GZB", "AMRO", day, 13, 0)
        self.assertTrue(choices)
        for x in choices:
            self.assertGreaterEqual(
                dt(x["second"]["dep"]) - dt(x["first"]["arr"]), mins(13)
            )

    def test_distance(self):
        stops = [
            ["A", None, "23:40", 1, 0],
            ["B", "00:05", "00:07", 2, 0],
            ["C", "01:00", None, 2, 0],
        ]
        service = ["1", "Test", [0], stops, "Test", 140]
        self.assertIsNone(tt.segment(service, 0, 1, now().date())["km"])
        self.assertEqual(tt.segment(service, 0, 2, now().date())["km"], 140)
        stops[1][4] = 33
        self.assertEqual(tt.segment(service, 0, 1, now().date())["km"], 33)

    @patch("rail.get")
    def test_live(self, get):
        day = now().date().isoformat()
        get.return_value = dict(
            trainName="Test",
            trainNumber="1",
            startDate=day,
            isLive=True,
            lastUpdatedAt=(now() - mins(1)).isoformat(),
            status="Running",
            delayMinutes=7,
            route=[
                dict(
                    isHalt=True,
                    stationCode="A",
                    scheduledArrival=(now() + mins(10)).isoformat(),
                )
            ],
        )
        self.assertTrue(network.live("1", day)["eta"])
        get.return_value["lastUpdatedAt"] = (now() - mins(60)).isoformat()
        self.assertIsNone(network.live("1", day)["eta"])
        with self.assertRaises(rail.Unavailable):
            network.live("2", day)

    def test_fog(self):
        data = dict(
            walk=2,
            change=2,
            access=0,
            arrival=now().isoformat(),
            departure=(now() + mins(60)).isoformat(),
            first=0,
            second=0,
            age=0,
            platforms=True,
        )
        result = assess(dict(data, fog=True))
        self.assertEqual(result["margin"], assess(data)["margin"])
        self.assertEqual(result["confidence"], "Limited")
        self.assertFalse(
            rank([dict(dep=data["departure"], number="1", status="Cancelled")], result)
        )

    @patch("network.live")
    def test_alternative(self, live):
        x = dict(
            number="1",
            origin="2031-01-01",
            dep="2031-01-01T08:00",
            arr="2031-01-01T09:00",
        )
        live.return_value = dict(
            status="Running", fresh=True, delay=7, stops=[dict(code="V")]
        )
        self.assertEqual(dt(app.check_option(x, "V")["arr"]), dt(x["arr"]) + mins(7))
        live.return_value["status"] = "Cancelled"
        self.assertIsNone(app.check_option(x, "V"))
