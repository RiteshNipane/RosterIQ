from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from .calendar import required_staff
from .types import EngineConfig, Metrics, RosterEntry
from .validate import month_dates, validate


def _key(employee_id: str, day: str) -> tuple[str, str]:
    return employee_id, day


def calculate_metrics(entries: list[RosterEntry], config: EngineConfig) -> Metrics:
    issues = validate(entries, config)
    dates = month_dates(config.month)
    rows = {(entry.employee_id, entry.date): entry for entry in entries}
    required_count = met_count = 0
    for process in config.processes:
        if not process.active:
            continue
        for day in dates:
            minimum = required_staff(process, day, config.holidays, config.coverage_rules)
            if minimum <= 0:
                continue
            required_count += 1
            working = {assignment.employee_id for assignment in config.assignments if assignment.process_id == process.id
                       and (entry := rows.get((assignment.employee_id, day))) and entry.status == "WORK"}
            met_count += int(len(working) >= minimum)
    weekly_offs: dict[str, int] = {}
    sundays: dict[str, int] = {}
    holidays: dict[str, int] = {}
    for employee in config.employees:
        weekly_offs[employee.id] = sum(entry.employee_id == employee.id and entry.status == "WEEKLY_OFF" for entry in entries)
        sundays[employee.id] = sum(day in dates and date.fromisoformat(day).weekday() == 6 and rows.get((employee.id, day), RosterEntry(employee.id, day, "HOLIDAY")).status == "WORK" for day in dates)
        holidays[employee.id] = sum(any(item.date == day for item in config.holidays) and rows.get((employee.id, day), RosterEntry(employee.id, day, "HOLIDAY")).status == "WORK" for day in dates)
    duty_values = list(sundays.values()) + list(holidays.values())
    fairness = max(0, 100 - ((max(duty_values) - min(duty_values)) * 12 if duty_values else 0))
    preferences = config.preferences
    checks = matches = 0
    for preference in preferences:
        for day in dates:
            weekday = date.fromisoformat(day).weekday()
            should_off = weekday in preference.preferred_off_weekdays
            should_avoid = weekday in preference.avoid_weekdays
            if should_off or should_avoid:
                checks += 1
                status = rows.get((preference.employee_id, day))
                matches += int((should_off and status is not None and status.status == "WEEKLY_OFF") or (should_avoid and (status is None or status.status != "WORK")))
    return Metrics(
        coverage_pct=100 if not required_count else round(met_count * 100 / required_count),
        error_count=sum(issue.severity == "ERROR" for issue in issues),
        warning_count=sum(issue.severity == "WARNING" for issue in issues),
        fairness_score=fairness,
        preference_satisfaction_pct=100 if not checks else round(matches * 100 / checks),
        weekly_off_counts=weekly_offs, sunday_duty_counts=sundays, holiday_duty_counts=holidays,
    )


def generate_roster(config: EngineConfig, *, preference_weight: float = 1, fairness_weight: float = 1) -> dict[str, object]:
    entries: dict[tuple[str, str], RosterEntry] = {}
    trace: list[str] = []
    dates = month_dates(config.month)
    approved = [leave for leave in config.leaves if leave.status == "APPROVED"]
    active = sorted((employee for employee in config.employees if employee.active), key=lambda employee: employee.id)
    for employee in active:
        assignments = [item for item in config.assignments if item.employee_id == employee.id]
        for day in dates:
            leave = next((item for item in approved if item.employee_id == employee.id and item.date_from <= day <= item.date_to), None)
            if leave:
                status = "COMPOFF" if leave.type == "COMPOFF" else "LEAVE"
            else:
                applicable = [process for assignment in assignments for process in config.processes if process.id == assignment.process_id]
                holiday = any(item.date == day and (item.scope == "GLOBAL" or any(process.brand_id == item.brand_id for process in applicable)) for item in config.holidays)
                status = "HOLIDAY" if holiday and all(required_staff(process, day, config.holidays, config.coverage_rules) == 0 for process in applicable) else "WORK"
            entries[_key(employee.id, day)] = RosterEntry(employee.id, day, status)

    weeks: dict[str, list[str]] = defaultdict(list)
    for day in dates:
        monday = date.fromisoformat(day) - timedelta(days=date.fromisoformat(day).weekday())
        weeks[monday.isoformat()].append(day)
    sunday_duties: dict[str, int] = defaultdict(int)
    holiday_duties: dict[str, int] = defaultdict(int)
    for employee in active:
        assigned = [item for item in config.assignments if item.employee_id == employee.id]
        for day in dates:
            if entries[_key(employee.id, day)].status != "WORK":
                continue
            if date.fromisoformat(day).weekday() == 6:
                sunday_duties[employee.id] += 1
            if any(item.date == day and (item.scope == "GLOBAL" or any(process.brand_id == item.brand_id for process in config.processes for assignment in assigned if assignment.process_id == process.id)) for item in config.holidays):
                holiday_duties[employee.id] += 1

    for employee in active:
        assignments = [item for item in config.assignments if item.employee_id == employee.id]
        preference = next((item for item in config.preferences if item.employee_id == employee.id), None)
        for monday, dates_in_week in weeks.items():
            candidates: list[tuple[float, str]] = []
            for day in dates_in_week:
                if entries[_key(employee.id, day)].status != "WORK":
                    continue
                open_count = 0
                score = 0.0
                for assignment in assignments:
                    process = next((item for item in config.processes if item.id == assignment.process_id), None)
                    if not process:
                        continue
                    minimum = required_staff(process, day, config.holidays, config.coverage_rules)
                    if not minimum:
                        continue
                    open_count += 1
                    working = {item.employee_id for item in config.assignments if item.process_id == process.id and
                               item.employee_id in {person.id for person in active} and entries.get(_key(item.employee_id, day), RosterEntry(item.employee_id, day, "HOLIDAY")).status == "WORK"}
                    slack_after = len(working) - 1 - minimum
                    score += max(-8, min(8, slack_after)) * 5
                    if slack_after < 0:
                        score -= 60
                if open_count == 0:
                    score += 100
                weekday = date.fromisoformat(day).weekday()
                if preference and weekday in preference.preferred_off_weekdays:
                    score += 14 * preference_weight
                if preference and weekday in preference.avoid_weekdays:
                    score += 8 * preference_weight
                if weekday == 6:
                    score += sunday_duties[employee.id] * 3 * fairness_weight
                if any(item.date == day for item in config.holidays):
                    score += holiday_duties[employee.id] * 3 * fairness_weight
                candidates.append((score, day))
            adjusted: list[tuple[float, str]] = []
            for candidate_score, candidate_day in candidates:
                trial_streak = trial_max = 0
                for check_day in dates:
                    working = check_day != candidate_day and entries[_key(employee.id, check_day)].status == "WORK"
                    trial_streak = trial_streak + 1 if working else 0
                    trial_max = max(trial_max, trial_streak)
                if trial_max > employee.max_consecutive_days:
                    candidate_score -= 1000 * (trial_max - employee.max_consecutive_days)
                adjusted.append((candidate_score, candidate_day))
            candidates = sorted(adjusted, key=lambda item: (-item[0], item[1]))
            wanted = max(0, min(7, employee.weekly_offs_per_week))
            placed = 0
            for score, day in candidates:
                if placed >= wanted:
                    break
                entries[_key(employee.id, day)] = RosterEntry(employee.id, day, "WEEKLY_OFF")
                if date.fromisoformat(day).weekday() == 6:
                    sunday_duties[employee.id] = max(0, sunday_duties[employee.id] - 1)
                if any(item.date == day for item in config.holidays):
                    holiday_duties[employee.id] = max(0, holiday_duties[employee.id] - 1)
                placed += 1
                trace.append(f"{employee.name}: weekly off {day} (week {monday}); score {score:g}.")
            if placed < wanted:
                trace.append(f"{employee.name}: only {placed}/{wanted} weekly offs fit during week {monday}.")
    repairs = 0
    while repairs < 100:
        roster = sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id))
        issues = validate(roster, config)
        baseline_errors = sum(issue.severity == "ERROR" for issue in issues)
        gap_keys = sorted({(issue.date, issue.process_id) for issue in issues
                           if issue.severity == "ERROR" and issue.process_id and issue.code in {"NO_COVERAGE", "UNDER_MIN_STAFF"}})
        best_change: tuple[tuple[str, str], tuple[str, str], RosterEntry, RosterEntry] | None = None
        best_error_count = baseline_errors
        for gap_day, process_id in gap_keys:
            assignments = sorted((item for item in config.assignments if item.process_id == process_id), key=lambda item: (item.role != "BACKUP", item.employee_id))
            for assignment in assignments:
                off_key = _key(assignment.employee_id, gap_day)
                off_entry = entries.get(off_key)
                if not off_entry or off_entry.status != "WEEKLY_OFF" or off_entry.locked:
                    continue
                day_obj = date.fromisoformat(gap_day)
                monday = day_obj - timedelta(days=day_obj.weekday())
                week_end = monday + timedelta(days=7)
                alternatives = sorted((entry for entry in entries.values() if entry.employee_id == assignment.employee_id and
                                      monday.isoformat() <= entry.date < week_end.isoformat() and entry.status == "WORK" and not entry.locked), key=lambda entry: entry.date)
                for alternative in alternatives:
                    new_off = RosterEntry(assignment.employee_id, gap_day, "WORK", off_entry.locked, "RESOLUTION")
                    new_work = RosterEntry(assignment.employee_id, alternative.date, "WEEKLY_OFF", alternative.locked, "RESOLUTION")
                    entries[off_key] = new_off
                    entries[_key(assignment.employee_id, alternative.date)] = new_work
                    trial_issues = validate(sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id)), config)
                    trial_errors = sum(issue.severity == "ERROR" for issue in trial_issues)
                    if trial_errors < best_error_count:
                        best_error_count = trial_errors
                        best_change = (off_key, _key(assignment.employee_id, alternative.date), off_entry, alternative)
                    entries[off_key] = off_entry
                    entries[_key(assignment.employee_id, alternative.date)] = alternative
        if best_change is None:
            break
        off_key, alternative_key, old_off, old_work = best_change
        entries[off_key] = RosterEntry(old_off.employee_id, old_off.date, "WORK", old_off.locked, "RESOLUTION")
        entries[alternative_key] = RosterEntry(old_work.employee_id, old_work.date, "WEEKLY_OFF", old_work.locked, "RESOLUTION")
        repairs += 1
        trace.append(f"Repair {repairs}: moved {old_off.employee_id}'s weekly off from {old_off.date} to {old_work.date} to reduce coverage gaps.")
    roster = sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id))
    issues = validate(roster, config)
    trace.append(f"Validation completed: {sum(issue.severity == 'ERROR' for issue in issues)} hard error(s), {sum(issue.severity == 'WARNING' for issue in issues)} warning(s).")
    return {"entries": roster, "unresolved_issues": issues, "metrics": calculate_metrics(roster, config), "trace": trace}
