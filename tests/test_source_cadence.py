"""Pure deterministic source clock tests, no database or cloud."""
import unittest
from datetime import datetime, timezone, timedelta

from backend.ingestion.source_cadence import SourceCadences, due_since, freshness


class TestSourceCadence(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2025,1,1,10,15,tzinfo=timezone.utc)

    def test_independent_due(self):
        c=SourceCadences()
        self.assertEqual(c.minutes("waste"),60)
        self.assertEqual(c.minutes("quality"),15)
        self.assertIsNone(c.minutes("states"))
        self.assertEqual(due_since(self.now,60),datetime(2025,1,1,10))
        self.assertEqual(due_since(self.now,15),datetime(2025,1,1,10,15))
        self.assertIsNone(due_since(self.now,None))

    def test_configuration(self):
        c=SourceCadences.from_dict({"waste":120,"quality":30,"states":None})
        self.assertEqual(c.minutes("waste"),120)
        for bad in ({"waste":True,"quality":15,"states":None},
                    {"waste":17,"quality":15,"states":None},
                    {"waste":60,"quality":5,"states":None},
                    {"waste":60,"quality":15,"states":15},
                    {"waste":60,"quality":15}):
            with self.assertRaises(ValueError):
                SourceCadences.from_dict(bad)

    def test_freshness_uses_evidence_not_poll_clock(self):
        last=self.now-timedelta(minutes=30)
        self.assertEqual(freshness(60,last,self.now)["status"],"within_cadence")
        self.assertEqual(freshness(15,last,self.now)["status"],"overdue")
        self.assertEqual(freshness(15,None,self.now)["status"],"unavailable")
        self.assertEqual(freshness(None,last,self.now)["status"],"cadence_unconfirmed")
        self.assertEqual(freshness(60,last,self.now,historical=True)["status"],"historical_only")
        self.assertEqual(freshness(15,self.now+timedelta(minutes=1),self.now)["status"],"future_evidence")
