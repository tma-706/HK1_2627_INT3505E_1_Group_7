"""Check diagnostic cases without Docker."""

import unittest

from baseline import BASELINE, CHECK_SECONDS, DISCOVERY_CHECKS, MIXED_CHECKS
from pilot import PILOTS, mix


class BaselineTest(unittest.TestCase):
    def test_independent_profiles(self):
        self.assertEqual(BASELINE, ("discovery-1", "discovery-3", "check-5", "check-10", "check-25"))
        self.assertTrue(set(BASELINE).isdisjoint(PILOTS))
        self.assertEqual(CHECK_SECONDS, 120)
        self.assertEqual(DISCOVERY_CHECKS, {"discovery-1": 1, "discovery-3": 3})

    def test_mixed_roles(self):
        for name, count in MIXED_CHECKS.items():
            with self.subTest(name=name):
                self.assertEqual(name, f"check-{count}")
                self.assertEqual(mix(count), {"discovery": count - count // 5 - 2 * ((count+5)//10), "publisher": count // 5,
                                              "claimant": (count+5)//10, "owner": (count+5)//10})
