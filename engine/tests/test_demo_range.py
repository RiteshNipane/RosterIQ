import unittest

from engine.demo_range import DEMO_RANGE, has_seeded_constraints
from engine.demo import create_demo_data


class DemoRangeTests(unittest.TestCase):
    def test_range_is_shared_and_outside_month_has_no_seeded_constraints(self):
        self.assertEqual(DEMO_RANGE, {"start": "2027-01", "end": "2027-02", "default": "2027-01"})
        self.assertTrue(has_seeded_constraints("2027-01"))
        self.assertTrue(has_seeded_constraints("2027-02"))
        self.assertFalse(has_seeded_constraints("2027-03"))
        config, _, _ = create_demo_data("2027-03")
        self.assertEqual(config.month, "2027-03")
        self.assertEqual(config.holidays, [])
        self.assertEqual(config.leaves, [])
        self.assertFalse(any(rule.date_from or rule.date_to for rule in config.coverage_rules))

    def test_february_fixtures_stay_inside_month(self):
        config, _, _ = create_demo_data("2027-02")
        self.assertTrue(all(leave.date_from.startswith("2027-02-") and leave.date_to.startswith("2027-02-") for leave in config.leaves))
        self.assertTrue(all(holiday.date.startswith("2027-02-") for holiday in config.holidays))
        self.assertTrue(all(not rule.date_from or rule.date_from.startswith("2027-02-") for rule in config.coverage_rules))


if __name__ == "__main__":
    unittest.main()
