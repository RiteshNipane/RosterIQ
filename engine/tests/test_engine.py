from __future__ import annotations

import unittest
import base64
import csv
import io
import zipfile
from dataclasses import asdict, replace
from datetime import date
from engine.calendar import is_required, required_staff
from engine.bridge import run as run_engine
from engine.compare import compare_plans
from engine.demo import create_demo_data
from engine.exports import export_roster_csv, export_roster_xlsx
from engine.generate import _improve_preferred_weekly_offs, calculate_metrics, generate_roster
from engine.regenerate import regenerate
from engine.resolution import Candidate, apply_resolution, suggest_resolutions
from engine.scenarios import absence_impact, evaluate_brand_capacity, find_scenarios, preview_absence
from engine.types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Issue, Leave, Preference, Process, RosterEntry
from engine.validate import effective_working_by_day, EngineIndex, validate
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

    def test_coverage_gap_is_one_primary_issue_not_three_duplicates(self) -> None:
        cfg = config(leaves=[Leave("e1", "2026-12-01", "2026-12-01", "PLANNED", "APPROVED")])
        codes = self.codes([work("2026-12-01", status="LEAVE")], cfg, "2026-12-01")
        self.assertEqual(codes.count("NO_COVERAGE"), 1)
        self.assertNotIn("UNDER_MIN_STAFF", codes)
        self.assertNotIn("LEAVE_BREAKS_COVERAGE", codes)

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

    def test_fairness_score_and_warning_share_pod_eligibility_and_one_day_count(self) -> None:
        closed_sunday = proc(id="p2", brand_id="b2", calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")
        cfg = config(
            employees=[person(), person("e2"), person("e3")],
            processes=[proc(), closed_sunday],
            assignments=[Assignment("e1", "p1"), Assignment("e2", "p1"), Assignment("e3", "p2")],
            coverage_rules=[CoverageRule("p1", 1), CoverageRule("p2", 1)],
        )
        idx = EngineIndex(cfg)
        uneven = [
            RosterEntry(employee.id, day, "WEEKLY_OFF" if employee.id == "e2" and day in {"2026-12-06", "2026-12-13"} else "WORK")
            for employee in cfg.employees for day in idx.dates
        ]
        metrics = calculate_metrics(uneven, cfg, index=idx)
        unfair_warnings = [issue for issue in validate(uneven, cfg, index=idx) if issue.code == "UNFAIR_DISTRIBUTION"]
        self.assertEqual(set(metrics.fairness_eligible_employee_ids), {"e1", "e2"})
        self.assertNotIn("e3", metrics.fairness_eligible_employee_ids)
        self.assertEqual(metrics.sunday_holiday_duty_counts["e1"], 4)
        self.assertEqual(metrics.sunday_holiday_duty_counts["e2"], 2)
        self.assertEqual(metrics.fairness_score, 76)
        self.assertEqual(len(unfair_warnings), 1)

        one_day_spread = [
            RosterEntry(employee.id, day, "WEEKLY_OFF" if employee.id == "e2" and day == "2026-12-06" else "WORK")
            for employee in cfg.employees for day in idx.dates
        ]
        balanced_metrics = calculate_metrics(one_day_spread, cfg, index=idx)
        balanced_warnings = [issue for issue in validate(one_day_spread, cfg, index=idx) if issue.code == "UNFAIR_DISTRIBUTION"]
        self.assertEqual(balanced_metrics.fairness_score, 88)
        self.assertFalse(balanced_warnings)

    def test_reports_comp_off_owed(self) -> None:
        cfg = config(holidays=[Holiday("2026-12-01", "Holiday")])
        self.assertIn("COMPOFF_OWED", self.codes([work("2026-12-01")], cfg, "2026-12-01"))

    def test_reports_overallocated_employee(self) -> None:
        cfg = config(processes=[proc(), proc(id="p2", name="Retention")], assignments=[Assignment("e1", "p1", allocation_pct=60), Assignment("e1", "p2", allocation_pct=50)])
        issues = [issue for issue in validate([work("2026-12-01")], cfg) if issue.employee_id == "e1"]
        self.assertEqual([issue.code for issue in issues].count("OVER_ALLOCATION"), 1)

    def test_floater_is_capped_at_two_backup_processes_per_day(self) -> None:
        processes = [proc(id=f"p{i}", name=f"Process {i}") for i in range(1, 4)]
        assignments = [
            *(Assignment("e1", process.id, "PRIMARY", 30) for process in processes),
            *(Assignment("e2", process.id, "BACKUP", 10) for process in processes),
        ]
        cfg = config(employees=[person("e1"), person("e2")], processes=processes, assignments=assignments)
        roster = [work("2026-12-01", "e1", "WEEKLY_OFF"), work("2026-12-01", "e2")]
        idx = EngineIndex(cfg)
        working, overcommitted = effective_working_by_day(roster, idx, "2026-12-01")
        self.assertEqual(sum("e2" in people for people in working.values()), 2)
        self.assertEqual(overcommitted["e2"], {"p3"})
        issues = validate(roster, cfg)
        self.assertEqual(sum(issue.code == "BACKUP_OVERCOMMITTED" and issue.employee_id == "e2" for issue in issues), 1)
        self.assertIn("p3", {issue.process_id for issue in issues if issue.code == "NO_COVERAGE"})

    def test_month_boundary_streak_includes_previous_month_work(self) -> None:
        cfg = config(month="2027-01", employees=[person(max_consecutive_days=6)])
        history = [work(f"2026-12-{day:02d}") for day in range(28, 32)]
        roster = [work(f"2027-01-{day:02d}") for day in range(1, 4)]
        issues = validate(roster, cfg, history_entries=history)
        self.assertTrue(any(issue.code == "MAX_CONSECUTIVE_EXCEEDED" and issue.date == "2027-01-03" for issue in issues))

    def test_month_boundary_weekly_off_is_not_duplicated(self) -> None:
        cfg = config(month="2027-01")
        history = [
            work("2026-12-28"), work("2026-12-29", status="WEEKLY_OFF"),
            work("2026-12-30"), work("2026-12-31"),
        ]
        result = generate_roster(cfg, history_entries=history)
        first_week_offs = [entry for entry in result["entries"] if entry.date <= "2027-01-03" and entry.status == "WEEKLY_OFF"]
        self.assertEqual(len(first_week_offs), 0)
        issues = validate(result["entries"], cfg, history_entries=history)
        self.assertFalse(any(issue.code == "WEEKLY_OFF_EXCEEDED" for issue in issues))

    def test_partial_first_week_without_history_generates_an_off(self) -> None:
        cfg = config(month="2027-01")
        roster = [work(f"2027-01-{day:02d}") for day in range(1, 4)]
        self.assertTrue(any(issue.code == "WEEKLY_OFF_MISSING" for issue in validate(roster, cfg)))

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

    def test_preference_outcomes_are_deterministic_and_weekly(self) -> None:
        cfg = config(
            processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")],
            preferences=[Preference("e1", [6], [0])],
        )
        first = generate_roster(cfg)
        second = generate_roster(cfg)
        self.assertEqual(first["metrics"].preference_outcomes, second["metrics"].preference_outcomes)
        self.assertTrue(all(outcome.week_start and outcome.reason for outcome in first["metrics"].preference_outcomes))
        self.assertTrue(all(outcome.preferred_weekdays == [6] for outcome in first["metrics"].preference_outcomes))

    def test_preference_metric_counts_preferred_off_weeks_not_avoid_days(self) -> None:
        cfg = config(
            processes=[proc(calendar_type="SUNDAYS_AND_HOLIDAYS_OFF")],
            preferences=[Preference("e1", [6], [0])],
        )
        idx = EngineIndex(cfg)
        entries = [
            RosterEntry("e1", day, "WEEKLY_OFF" if idx.weekdays[day] == 6 else "WORK")
            for day in idx.dates
        ]
        metrics = calculate_metrics(entries, cfg, index=idx)
        self.assertEqual(metrics.preference_opportunities, 4)
        self.assertEqual(metrics.preferred_offs_honored, 4)
        self.assertEqual(metrics.preference_satisfaction_pct, 100)

    def test_preference_improvement_never_adds_hard_errors(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        baseline = generate_roster(cfg, preference_weight=0, fairness_weight=0)["entries"]
        entries = {(entry.employee_id, entry.date): entry for entry in baseline}
        before = {
            (issue.code, issue.date, issue.process_id, issue.employee_id)
            for issue in validate(baseline, cfg) if issue.severity == "ERROR"
        }
        _improve_preferred_weekly_offs(
            entries, cfg, EngineIndex(cfg), [], preference_weight=2, fairness_weight=0.5,
        )
        after = {
            (issue.code, issue.date, issue.process_id, issue.employee_id)
            for issue in validate(list(entries.values()), cfg) if issue.severity == "ERROR"
        }
        self.assertLessEqual(after, before)

    def test_preference_first_is_not_worse_than_fairness_first_on_seed(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        plans = compare_plans(cfg)
        self.assertGreaterEqual(
            plans["preference_first"]["metrics"].preference_satisfaction_pct,
            plans["fairness_first"]["metrics"].preference_satisfaction_pct,
        )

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
    def test_roster_csv_contains_roster_and_issues_sections(self) -> None:
        cfg, brands, pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        issue = Issue("UNDER_MIN_STAFF", "ERROR", "2027-01-04", "Coverage below minimum, needs review", "A required process is short", employee_id="e01", brand_id="b01", process_id="p01-cs")
        text = export_roster_csv(cfg, entries, [issue], pods, brands)
        rows = list(csv.reader(io.StringIO(text)))
        self.assertEqual(rows[0], ["employee", "pod", "date", "status"])
        self.assertIn(["Aarav Mehta", "Evergreen", "2027-01-01", "WORK"], rows)
        issue_section = rows.index(["Issues"])
        self.assertEqual(rows[issue_section + 1], ["code", "severity", "date", "message", "employee", "brand", "process"])
        self.assertEqual(rows[issue_section + 2][:5], ["UNDER_MIN_STAFF", "ERROR", "2027-01-04", "Coverage below minimum, needs review", "Aarav Mehta"])

    def test_roster_xlsx_is_valid_workbook_with_issue_sheet(self) -> None:
        cfg, brands, pods = create_demo_data()
        issue = Issue("UNDER_MIN_STAFF", "ERROR", "2027-01-04", "Coverage below minimum", "A required process is short", employee_id="e01", brand_id="b01", process_id="p01-cs")
        data = export_roster_xlsx(cfg, generate_roster(cfg)["entries"], [issue], pods, brands)
        with zipfile.ZipFile(io.BytesIO(data)) as workbook:
            self.assertIsNone(workbook.testzip())
            manifest = workbook.read("xl/workbook.xml").decode()
            issue_sheet = workbook.read("xl/worksheets/sheet2.xml").decode()
        self.assertIn('name="Roster"', manifest)
        self.assertIn('name="Issues"', manifest)
        self.assertIn("UNDER_MIN_STAFF", issue_sheet)

    def test_engine_bridge_returns_downloadable_csv_and_xlsx(self) -> None:
        cfg, brands, pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        issue = Issue("UNDER_MIN_STAFF", "ERROR", "2027-01-04", "Coverage below minimum", "A required process is short", employee_id="e01", brand_id="b01", process_id="p01-cs")
        payload = {
            "config": asdict(cfg),
            "entries": [asdict(entry) for entry in entries],
            "issues": [asdict(issue)],
            "pods": pods,
            "brands": brands,
        }
        csv_result = run_engine({"op": "export_csv", **payload})
        xlsx_result = run_engine({"op": "export_xlsx", **payload})
        self.assertIn("employee,pod,date,status", csv_result["csv"])
        self.assertIn("UNDER_MIN_STAFF", csv_result["csv"])
        workbook_bytes = base64.b64decode(xlsx_result["xlsx_base64"])
        with zipfile.ZipFile(io.BytesIO(workbook_bytes)) as workbook:
            self.assertIsNone(workbook.testzip())
            self.assertIn("xl/worksheets/sheet2.xml", workbook.namelist())

    def test_seeded_month_repairs_to_zero_hard_errors(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        result = generate_roster(cfg)
        issues = result["unresolved_issues"]
        self.assertEqual(result["metrics"].error_count, 0)
        self.assertEqual(result["metrics"].coverage_pct, 100)
        self.assertFalse(any(issue.severity == "ERROR" for issue in issues))
        self.assertTrue(any(issue.severity == "WARNING" for issue in issues))
        # The seeded roster has no hard coverage failures. The greedy generator may
        # still expose a small pod weekend-duty spread as a warning for review.
        pod_count = len({employee.pod_id for employee in cfg.employees if employee.pod_id})
        self.assertLessEqual(sum(issue.code == "UNFAIR_DISTRIBUTION" for issue in issues), pod_count)
        self.assertIn("Validation completed: 0 hard error(s)", result["trace"][-1])

    def test_leave_gap_has_ranked_backup_resolution(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        day = "2027-01-07"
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
        self.assertFalse(any(issue.severity == "ERROR" for issue in applied["issues"]))

    def test_single_owner_scenario_uses_sunday_and_marks_one_primary_gap(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        original_entries = entries.copy()
        scenario = find_scenarios(cfg, entries)["single_owner_sunday"]
        self.assertTrue(scenario)
        self.assertEqual(date.fromisoformat(scenario["date"]).weekday(), 6)
        self.assertEqual(scenario["process_id"], "p01-cs")
        preview = preview_absence(entries, cfg, scenario["employee_id"], scenario["date"])
        self.assertEqual(len(preview["primary_gaps"]), 1)
        self.assertEqual(preview["primary_gaps"][0]["process_id"], "p01-cs")
        self.assertEqual(entries, original_entries)

    def test_three_employee_monday_capacity_names_cover(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        scenario = find_scenarios(cfg, entries)["three_employee_monday"]
        self.assertEqual(date.fromisoformat(scenario["date"]).weekday(), 0)
        self.assertEqual(scenario["process_id"], "p21-ndr")
        self.assertEqual(EngineIndex(cfg).req_cache[("p21-ndr", scenario["date"])], 2)
        capacity = evaluate_brand_capacity(entries, cfg, "b21", "e21", scenario["date"])
        self.assertIn(capacity["verdict"], {"CAN_COVER", "CAN_COVER_WITH_COST"})
        ndr = next(item for item in capacity["processes"] if item["process_id"] == "p21-ndr")
        self.assertTrue(any(item["employee_id"] == "e22" and item["can_cover"] for item in ndr["who_can_cover"]))

    def test_capacity_reports_cannot_cover_with_explanation(self) -> None:
        cfg = config()
        roster = [RosterEntry("e1", "2026-12-01", "WORK")]
        result = evaluate_brand_capacity(roster, cfg, "b1", "e1", "2026-12-01")
        self.assertEqual(result["verdict"], "CANNOT_COVER")
        self.assertIn("no assigned available cover", result["processes"][0]["explanation"])

    def test_capacity_labels_off_day_cover_with_comp_off_cost(self) -> None:
        cfg = config(
            employees=[person(), person("e2")],
            assignments=[Assignment("e1", "p1", "PRIMARY", 70), Assignment("e2", "p1", "BACKUP", 30)],
        )
        roster = [RosterEntry("e1", "2026-12-01", "WORK"), RosterEntry("e2", "2026-12-01", "WEEKLY_OFF")]
        result = evaluate_brand_capacity(roster, cfg, "b1", "e1", "2026-12-01")
        self.assertEqual(result["verdict"], "CAN_COVER_WITH_COST")
        self.assertTrue(any(item["employee_id"] == "e2" and item["costs_comp_off"] and item["can_cover"] for item in result["processes"][0]["who_can_cover"]))

    def test_multibrand_absence_impact_lists_each_brand(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        scenario = find_scenarios(cfg, entries)["multi_brand_absence"]
        self.assertEqual(EngineIndex(cfg).req_cache[("p25-cs", scenario["date"])], 3)
        impacts = absence_impact(entries, cfg, scenario["employee_id"], scenario["date"])
        self.assertGreater(len({item["brand_id"] for item in impacts}), 1)
        self.assertIn("p25-cs", {item["process_id"] for item in impacts})

    def test_scenario_preview_does_not_mutate_inputs_and_returns_ranked_resolution(self) -> None:
        cfg, _brands, _pods = create_demo_data()
        entries = generate_roster(cfg)["entries"]
        before_config, before_entries = cfg, entries.copy()
        scenario = find_scenarios(cfg, entries)["multi_brand_absence"]
        preview = preview_absence(entries, cfg, scenario["employee_id"], scenario["date"])
        self.assertIs(cfg, before_config)
        self.assertEqual(entries, before_entries)
        self.assertTrue(any(row["issue"].code == "UNDER_MIN_STAFF" for row in preview["resolutions"]))
        ranked = next(row["candidates"] for row in preview["resolutions"] if row["issue"].code == "UNDER_MIN_STAFF")
        self.assertTrue(ranked)
        self.assertTrue(all(candidate.reasons for candidate in ranked))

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
        recipients = {(notice["user_role"], notice["recipient_employee_id"]) for notice in notices}
        self.assertEqual(recipients, {("EMPLOYEE", "e02"), ("POD_LEAD", "e01")})
        employee_note = next(notice for notice in notices if notice["recipient_employee_id"] == "e02")
        self.assertIn("2027-01-04", str(employee_note["body"]))
        self.assertIn("->", str(employee_note["body"]))
        self.assertIn("employeeId=e02", str(employee_note["link"]))
        self.assertIn("date=2027-01-04", str(employee_note["link"]))
        self.assertNotIn(("EMPLOYEE", "e03"), recipients)

    def test_resolution_notifies_exact_coverer_absent_leads_and_manager(self) -> None:
        cfg, _brands, pods = create_demo_data()
        before = [RosterEntry("e02", "2027-01-20", "LEAVE"), RosterEntry("e31", "2027-01-20", "WEEKLY_OFF")]
        after = [RosterEntry("e02", "2027-01-20", "LEAVE"), RosterEntry("e31", "2027-01-20", "WORK", source="RESOLUTION")]
        issue = Issue("UNDER_MIN_STAFF", "ERROR", "2027-01-20", "CS below minimum", "Owner absent", employee_id=None, brand_id="b25", process_id="p25-cs")
        candidate = Candidate("e31", "Floater 31", 80, ["Trained backup", "Available"], True, "SWAP_WEEKLY_OFF")
        notices = notify("resolution_applied", {
            "candidate": candidate, "issue": issue, "covering_employee_id": "e31", "absent_employee_id": "e02",
            "costs_comp_off": True, "before": before, "after": after, "employees": cfg.employees, "pods": pods,
        })
        recipients = {(notice["user_role"], notice["recipient_employee_id"]) for notice in notices}
        self.assertEqual(recipients, {
            ("EMPLOYEE", "e31"), ("EMPLOYEE", "e02"), ("POD_LEAD", "e01"),
            ("POD_LEAD", "e28"), ("OPS_MANAGER", None),
        })
        coverer = next(notice for notice in notices if notice["recipient_employee_id"] == "e31")
        self.assertIn("WEEKLY_OFF -> WORK", str(coverer["body"]))
        self.assertIn("1 comp-off", str(coverer["body"]))
        absent = next(notice for notice in notices if notice["recipient_employee_id"] == "e02")
        self.assertIn("Sana Qureshi", str(absent["body"]))
        self.assertIn("p25-cs", str(absent["body"]))
        self.assertIn("1 comp-off", str(absent["body"]))
        self.assertIn("issueCode=UNDER_MIN_STAFF", str(absent["link"]))
        self.assertNotIn(("EMPLOYEE", "e03"), recipients)


if __name__ == "__main__":
    unittest.main()
