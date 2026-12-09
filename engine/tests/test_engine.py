from __future__ import annotations

import unittest
from dataclasses import replace
from engine.calendar import is_required, required_staff
from engine.demo import create_demo_data
from engine.generate import generate_roster
from engine.regenerate import regenerate
from engine.resolution import apply_resolution, suggest_resolutions
from engine.types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Issue, Leave, Preference, Process, RosterEntry
from engine.validate import validate
from engine.workflow import can_publish, notify


def person(employee_id: str = "e1", **changes: object) -> Employee:
    values: dict[str, object] = {"id": employee_id, "name": employee_id, "pod_id": "pod1", "active": True, "max_consecutive_days": 6, "weekly_offs_per_week": 1}
    values.update(changes)
    return Employee(**values)  # type: ignore[arg-type]


def proc(**changes: object) -> Process:
    values: dict[str, object] = {"id": "p1", "brand_id": "b1", "name": "Customer Support", "calendar_type": "ALL_365", "active": True}
    values.update(changes)
    return Process(**values)  # type: ignore[arg-type]


def config(**changes: object) -> EngineConfig:
    values: dict[str, object] = {
        "month": "2026-12", "employees": [person()], "processes": [proc()],
        "assignments": [Assignment("e1", "p1", "PRIMARY", 100)],
        "coverage_rules": [CoverageRule("p1", 1)], "holidays": [], "leaves": [], "preferences": [],
    }
    values.update(changes)
    return EngineConfig(**values)  # type: ignore[arg-type]


def work(day: str, employee_id: str = "e1", status: str = "WORK", **changes: object) -> RosterEntry:
    return RosterEntry(employee_id, day, status, **changes)  # type: ignore[arg-type]


class CalendarTests(unittest.TestCase):
    def test_all_365_includes_sunday(self) -> None:
        self.assertTrue(is_required(proc(), "2026-12-13", [Holiday("2026-12-13", "Holiday")]))

    def test_all_365_includes_holiday(self) -> None:
        self.assertTrue(is_required(proc(), "2026-12-25", [Holiday("2026-12-25", "Holiday")]))

    def test_daily_calendar_includes_weekday(self) -> None:
        self.assertTrue(is_required(proc(calendar_type="DAILY_EXCEPT_HOLIDAYS"), "2026-12-14", []))

    def test_daily_calendar_skips_global_holiday(self) -> None:
        self.assertFalse(is_required(proc(calendar_type="DAILY_EXCEPT_HOLIDAYS"), "2026-12-25", [Holiday("2026-12-25", "Holiday")]))

    def test_brand_holiday_only_closes_matching_brand(self) -> None:
        holiday = Holiday("2026-12-25", "Brand day", "BRAND", "b1")
        self.assertFalse(is_required(proc(calendar_type="DAILY_EXCEPT_HOLIDAYS"), "2026-12-25", [holiday]))
        self.assertTrue(is_required(proc(id="p2", brand_id="b2", calendar_type="DAILY_EXCEPT_HOLIDAYS"), "2026-12-25", [holiday]))

    def test_sunday_and_holiday_calendar_skips_sunday(self) -> None:
        self.assertFalse(is_required(proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF"), "2026-12-13", []))

    def test_sunday_and_holiday_calendar_skips_holiday_weekday(self) -> None:
        self.assertFalse(is_required(proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF"), "2026-12-25", [Holiday("2026-12-25", "Holiday")]))

    def test_default_minimum_applies_on_required_day(self) -> None:
        self.assertEqual(required_staff(proc(), "2026-12-14", [], [CoverageRule("p1", 2)]), 2)

    def test_closed_day_requires_zero_staff(self) -> None:
        self.assertEqual(required_staff(proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF"), "2026-12-13", [], [CoverageRule("p1", 2)]), 0)

    def test_weekday_rule_overrides_default(self) -> None:
        self.assertEqual(required_staff(proc(), "2026-12-14", [], [CoverageRule("p1", 1), CoverageRule("p1", 3, weekday=0)]), 3)

    def test_date_rule_overrides_weekday_rule(self) -> None:
        rules = [CoverageRule("p1", 1), CoverageRule("p1", 2, weekday=0), CoverageRule("p1", 4, date_from="2026-12-14", date_to="2026-12-14")]
        self.assertEqual(required_staff(proc(), "2026-12-14", [], rules), 4)

    def test_narrower_date_range_wins(self) -> None:
        rules = [CoverageRule("p1", 1), CoverageRule("p1", 2, date_from="2026-12-01", date_to="2026-12-31"), CoverageRule("p1", 4, date_from="2026-12-14", date_to="2026-12-14")]
        self.assertEqual(required_staff(proc(), "2026-12-14", [], rules), 4)


class ValidationTests(unittest.TestCase):
    def codes(self, entries: list[RosterEntry], cfg: EngineConfig, day: str | None = None) -> list[str]:
        return [issue.code for issue in validate(entries, cfg) if day is None or issue.date == day]

    def test_reports_no_coverage(self) -> None:
        self.assertIn("NO_COVERAGE", self.codes([], config(), "2026-12-01"))

    def test_reports_under_minimum(self) -> None:
        cfg = config(employees=[person(), person("e2")], assignments=[Assignment("e1", "p1"), Assignment("e2", "p1")], coverage_rules=[CoverageRule("p1", 2)])
        self.assertIn("UNDER_MIN_STAFF", self.codes([work("2026-12-01")], cfg, "2026-12-01"))

    def test_reports_leave_breaking_coverage(self) -> None:
        cfg = config(leaves=[Leave("e1", "2026-12-01", "2026-12-01", "PLANNED", "APPROVED")])
        codes = self.codes([work("2026-12-01", status="LEAVE")], cfg, "2026-12-01")
        self.assertIn("LEAVE_BREAKS_COVERAGE", codes)

    def test_reports_work_and_off_double_booking(self) -> None:
        self.assertIn("DOUBLE_BOOKED", self.codes([work("2026-12-01"), work("2026-12-01", status="WEEKLY_OFF")], config(), "2026-12-01"))

    def test_reports_approved_leave_conflict(self) -> None:
        cfg = config(leaves=[Leave("e1", "2026-12-01", "2026-12-01", "PLANNED", "APPROVED")])
        self.assertIn("ENTRY_CONFLICT", self.codes([work("2026-12-01")], cfg, "2026-12-01"))

    def test_reports_maximum_consecutive_days(self) -> None:
        entries = [work(f"2026-12-{day:02d}") for day in range(1, 8)]
        self.assertIn("MAX_CONSECUTIVE_EXCEEDED", self.codes(entries, config()))

    def test_reports_missing_weekly_off(self) -> None:
        entries = [work(f"2026-12-{day:02d}") for day in range(7, 14)]
        self.assertIn("WEEKLY_OFF_MISSING", self.codes(entries, config()))

    def test_reports_preference_violation(self) -> None:
        cfg = config(preferences=[Preference("e1", [0], [])])
        self.assertIn("PREFERENCE_VIOLATED", self.codes([work("2026-12-14")], cfg, "2026-12-14"))

    def test_reports_single_point_of_failure(self) -> None:
        self.assertIn("SINGLE_POINT_OF_FAILURE", self.codes([work("2026-12-01")], config(), "2026-12-01"))

    def test_reports_low_slack(self) -> None:
        self.assertIn("LOW_SLACK", self.codes([work("2026-12-01")], config(), "2026-12-01"))

    def test_reports_comp_off_owed(self) -> None:
        cfg = config(holidays=[Holiday("2026-12-01", "Holiday")])
        self.assertIn("COMPOFF_OWED", self.codes([work("2026-12-01")], cfg, "2026-12-01"))

    def test_reports_overallocated_employee(self) -> None:
        cfg = config(processes=[proc(), proc(id="p2", name="Retention")], assignments=[Assignment("e1", "p1", allocation_pct=60), Assignment("e1", "p2", allocation_pct=50)])
        self.assertIn("DOUBLE_BOOKED", self.codes([work("2026-12-01")], cfg, "2026-12-01"))

    def test_working_assignee_meets_coverage_on_that_date(self) -> None:
        self.assertNotIn("NO_COVERAGE", self.codes([work("2026-12-01")], config(), "2026-12-01"))

    def test_inactive_employee_does_not_cover(self) -> None:
        cfg = config(employees=[person(active=False)])
        self.assertIn("NO_COVERAGE", self.codes([work("2026-12-01")], cfg, "2026-12-01"))

    def test_sunday_closed_process_has_no_sunday_gap(self) -> None:
        cfg = config(processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")])
        self.assertNotIn("NO_COVERAGE", self.codes([], cfg, "2026-12-13"))

    def test_issue_has_explanation_and_suggestions(self) -> None:
        issue = next(item for item in validate([], config()) if item.code == "NO_COVERAGE")
        self.assertTrue(issue.why)
        self.assertIsInstance(issue.suggestions, list)


class GenerationTests(unittest.TestCase):
    def test_generation_is_deterministic(self) -> None:
        cfg = config(processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")])
        first, second = generate_roster(cfg), generate_roster(cfg)
        self.assertEqual(first["entries"], second["entries"])
        self.assertEqual(first["trace"], second["trace"])

    def test_sundays_off_owner_gets_sunday_weekly_off(self) -> None:
        cfg = config(processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")])
        result = generate_roster(cfg)
        entry = next(item for item in result["entries"] if item.date == "2026-12-13")
        self.assertEqual(entry.status, "WEEKLY_OFF")

    def test_infeasible_generation_returns_errors(self) -> None:
        result = generate_roster(config())
        self.assertTrue(any(issue.severity == "ERROR" for issue in result["unresolved_issues"]))

    def test_resolution_prefers_process_backup(self) -> None:
        cfg = config(employees=[person(), person("e2")], assignments=[Assignment("e1", "p1", "PRIMARY"), Assignment("e2", "p1", "BACKUP")])
        issue = Issue("NO_COVERAGE", "ERROR", "2026-12-01", "gap", "absent", process_id="p1", employee_id="e1")
        candidates = suggest_resolutions(issue, [work("2026-12-01", "e2")], cfg)
        self.assertEqual(candidates[0].employee_id, "e2")
        self.assertTrue(any("backup" in reason.lower() for reason in candidates[0].reasons))

    def test_regeneration_preserves_locked_manual_entries(self) -> None:
        cfg = config(processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")])
        original = generate_roster(cfg)["entries"]
        manual = [replace(entry, status="WEEKLY_OFF", locked=True, source="MANUAL") if entry.date == "2026-12-08" else entry for entry in original]
        result = regenerate(manual, cfg, employee_ids=["e1"], dates=["2026-12-07"])
        preserved = next(entry for entry in result["entries"] if entry.date == "2026-12-08")
        self.assertEqual((preserved.status, preserved.locked, preserved.source), ("WEEKLY_OFF", True, "MANUAL"))

    def test_minimal_diff_leaves_other_employees_untouched(self) -> None:
        cfg = config(
            employees=[person(), person("e2")],
            processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")],
            assignments=[Assignment("e1", "p1", "PRIMARY", 70), Assignment("e2", "p1", "BACKUP", 30)],
        )
        original = generate_roster(cfg)["entries"]
        result = regenerate(original, cfg, employee_ids=["e1"], dates=["2026-12-07"])
        for entry in result["entries"]:
            if entry.employee_id == "e1":
                continue
            before = next(item for item in original if item.employee_id == entry.employee_id and item.date == entry.date)
            self.assertEqual(entry, before)


class DemoValidationTests(unittest.TestCase):
    def test_seeded_month_repairs_to_zero_hard_errors(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        result = generate_roster(cfg)
        issues = result["unresolved_issues"]
        self.assertEqual(result["metrics"].error_count, 0)
        self.assertEqual(result["metrics"].coverage_pct, 100)
        self.assertFalse(any(issue.severity == "ERROR" for issue in issues))
        self.assertTrue(any(issue.severity == "WARNING" for issue in issues))
        self.assertFalse(any(issue.code == "UNFAIR_DISTRIBUTION" for issue in issues))
        self.assertIn("Validation completed: 0 hard error(s)", result["trace"][-1])

    def test_demo_leave_opens_gap_and_ranked_backup_clears_it(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        day = "2027-01-02"
        cfg = replace(cfg, leaves=[*cfg.leaves, Leave("e01", day, day, "PLANNED", "APPROVED")])
        changed = [replace(entry, status="LEAVE", source="MANUAL") if entry.employee_id == "e01" and entry.date == day else entry for entry in entries]
        issues = validate(changed, cfg)
        gap = next(issue for issue in issues if issue.code == "NO_COVERAGE" and issue.date == day and issue.process_id == "p01-cs")
        candidates = suggest_resolutions(gap, changed, cfg)
        self.assertGreaterEqual(len(candidates), 2)
        self.assertTrue(all(candidate.reasons for candidate in candidates[:2]))
        self.assertGreaterEqual(candidates[0].score, candidates[1].score)
        applied = apply_resolution(candidates[0], gap, changed, cfg)
        self.assertFalse(any(issue.severity == "ERROR" and issue.process_id == "p01-cs" and issue.date == day for issue in applied["issues"]))

    def test_publish_gate_blocks_hard_errors(self) -> None:
        issues = validate([], config())
        self.assertFalse(can_publish(issues))
        blockers = [issue for issue in issues if issue.severity == "ERROR"]
        self.assertTrue(blockers)
        self.assertTrue(all(issue.code for issue in blockers))

    def test_published_change_notifies_only_affected_people(self) -> None:
        cfg, _brands, pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        changed = [replace(entry, status="LEAVE", source="MANUAL") if entry.employee_id == "e02" and entry.date == "2027-01-04" else entry for entry in entries]
        notices = notify("published_changed", {"before": entries, "after": changed, "employees": cfg.employees, "pods": pods})
        recipients = {notice["recipient_employee_id"] for notice in notices}
        self.assertEqual(recipients, {"e02", "e01"})
        employee_note = next(notice for notice in notices if notice["recipient_employee_id"] == "e02")
        self.assertIn("2027-01-04", str(employee_note["body"]))
        self.assertIn("->", str(employee_note["body"]))
        self.assertNotIn("e03", recipients)


if __name__ == "__main__":
    unittest.main()
