from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from .calendar import is_holiday_for_process, required_staff
from .types import EngineConfig, Issue, RosterEntry

ERRORS = {"NO_COVERAGE", "UNDER_MIN_STAFF", "LEAVE_BREAKS_COVERAGE", "DOUBLE_BOOKED", "ENTRY_CONFLICT", "MAX_CONSECUTIVE_EXCEEDED", "WEEKLY_OFF_MISSING"}


def month_dates(month: str) -> list[str]:
    year_text, month_text = month.split("-")
    year, month_number = int(year_text), int(month_text)
    first = date(year, month_number, 1)
    next_month = date(year + (month_number == 12), month_number % 12 + 1, 1)
    return [(first + timedelta(days=offset)).isoformat() for offset in range((next_month - first).days)]


def validate(roster: list[RosterEntry], config: EngineConfig) -> list[Issue]:
    issues: list[Issue] = []
    def add(code: str, day: str, message: str, why: str, **fields: object) -> None:
        issues.append(Issue(code=code, severity="ERROR" if code in ERRORS else "WARNING", date=day,
                            message=message, why=why, **fields))  # type: ignore[arg-type]

    dates = month_dates(config.month)
    people = {person.id: person for person in config.employees}
    rows: dict[tuple[str, str], list[RosterEntry]] = defaultdict(list)
    for entry in roster:
        rows[(entry.employee_id, entry.date)].append(entry)
    def entry_for(employee_id: str, day: str) -> RosterEntry | None:
        entries = rows.get((employee_id, day), [])
        return next((item for item in entries if item.status == "WORK"), entries[0] if entries else None)
    def approved_leave(employee_id: str, day: str) -> bool:
        return any(item.employee_id == employee_id and item.status == "APPROVED" and item.date_from <= day <= item.date_to for item in config.leaves)

    for (employee_id, day), entries in rows.items():
        statuses = {entry.status for entry in entries}
        if ("WORK" in statuses and len(statuses) > 1) or len(entries) > 1:
            add("DOUBLE_BOOKED", day, "Employee has conflicting or duplicate roster entries.", "An employee can have only one roster status per date.", employee_id=employee_id)
        if approved_leave(employee_id, day) and any(entry.status == "WORK" for entry in entries):
            add("ENTRY_CONFLICT", day, "Work entry conflicts with approved leave.", "Approved leave blocks work on this date.", employee_id=employee_id,
                suggestions=["Keep the approved leave and assign a trained backup."])

    for day in dates:
        for employee in config.employees:
            entries = rows.get((employee.id, day), [])
            if not entries:
                continue
            assigned_processes = [process for assignment in config.assignments if assignment.employee_id == employee.id
                                  for process in config.processes if process.id == assignment.process_id]
            holiday = any(is_holiday_for_process(process, day, config.holidays) for process in assigned_processes)
            required = any(required_staff(process, day, config.holidays, config.coverage_rules) > 0 for process in assigned_processes)
            if any(entry.status == "WORK" for entry in entries) and holiday and not required:
                add("ENTRY_CONFLICT", day, "Work entry conflicts with a non-working holiday.", "None of this employee's assigned processes requires holiday coverage.", employee_id=employee.id)
            if any(entry.status == "WORK" for entry in entries) and holiday and required:
                add("COMPOFF_OWED", day, "Holiday work creates a comp-off liability.", "The employee is working because an assigned process requires coverage.", employee_id=employee.id,
                    suggestions=["Record a comp-off on a future date."])

        for process in (item for item in config.processes if item.active):
            minimum = required_staff(process, day, config.holidays, config.coverage_rules)
            if minimum <= 0:
                continue
            assignments = [assignment for assignment in config.assignments if assignment.process_id == process.id
                           and people.get(assignment.employee_id) and people[assignment.employee_id].active]
            working_ids = {assignment.employee_id for assignment in assignments
                           if (entry := entry_for(assignment.employee_id, day)) and entry.status == "WORK"}
            common = {"brand_id": process.brand_id, "process_id": process.id}
            if not working_ids:
                add("NO_COVERAGE", day, f"{process.name} has no working assignee.", "The process requires coverage, but nobody assigned is working.",
                    **common, suggestions=["Assign a trained backup or review the operating calendar."])
            if len(working_ids) < minimum:
                add("UNDER_MIN_STAFF", day, f"{process.name} has {len(working_ids)} working assignee(s); {minimum} required.", "Working staff is below the minimum coverage rule.", **common)
                caused_by_absence = any(approved_leave(assignment.employee_id, day) or (entry_for(assignment.employee_id, day) and entry_for(assignment.employee_id, day).status == "WEEKLY_OFF") for assignment in assignments)
                if caused_by_absence:
                    add("LEAVE_BREAKS_COVERAGE", day, f"{process.name} coverage is reduced by leave or a weekly off.", "An assigned employee is unavailable on a required coverage day.", **common,
                        suggestions=["Move a weekly off to a slack day or use a trained backup."])
            primaries = [assignment for assignment in assignments if assignment.role == "PRIMARY"]
            backups = [assignment for assignment in assignments if assignment.role == "BACKUP"]
            first_required_day = next((candidate for candidate in dates if required_staff(process, candidate, config.holidays, config.coverage_rules) > 0), day)
            if len(primaries) == 1 and not backups and day == first_required_day:
                add("SINGLE_POINT_OF_FAILURE", day, f"{process.name} has one assignee and no backup.", "One absence can leave the process uncovered.", **common,
                    suggestions=["Assign a trained backup, preferably in the same pod."])
            if len(working_ids) == minimum:
                add("LOW_SLACK", day, f"{process.name} is at minimum coverage.", "There is no spare working assignee to absorb an absence.", **common)

    for employee in (person for person in config.employees if person.active):
        allocation = sum(item.allocation_pct for item in config.assignments if item.employee_id == employee.id)
        work_dates = [day for day in dates if (entry := entry_for(employee.id, day)) and entry.status == "WORK"]
        if allocation > 100:
            for day in work_dates:
                add("DOUBLE_BOOKED", day, f"{employee.name} has {allocation}% assigned allocation.", "Process allocations exceed 100%.", employee_id=employee.id)
        streak = 0
        for day in dates:
            entry = entry_for(employee.id, day)
            streak = streak + 1 if entry and entry.status == "WORK" else 0
            if streak == employee.max_consecutive_days + 1:
                add("MAX_CONSECUTIVE_EXCEEDED", day, f"{employee.name} works more than {employee.max_consecutive_days} consecutive days.", "The configured consecutive-work limit was exceeded.", employee_id=employee.id)
        weeks: dict[str, list[str]] = defaultdict(list)
        for day in dates:
            monday = date.fromisoformat(day) - timedelta(days=date.fromisoformat(day).weekday())
            weeks[monday.isoformat()].append(day)
        for week_dates in weeks.values():
            off_count = sum(1 for day in week_dates if (entry := entry_for(employee.id, day)) and entry.status == "WEEKLY_OFF")
            expected = min(employee.weekly_offs_per_week, len(week_dates))
            if off_count < expected:
                add("WEEKLY_OFF_MISSING", week_dates[-1], f"{employee.name} has {off_count} weekly off(s); {expected} required.", "The weekly-off rule is not met.", employee_id=employee.id)
        preference = next((item for item in config.preferences if item.employee_id == employee.id), None)
        if preference:
            for day in dates:
                entry = entry_for(employee.id, day)
                if entry and entry.status == "WORK" and date.fromisoformat(day).weekday() in preference.preferred_off_weekdays + preference.avoid_weekdays:
                    add("PREFERENCE_VIOLATED", day, f"{employee.name}'s workday conflicts with a weekday preference.", "This soft preference yields to required coverage.", employee_id=employee.id)

    pods = {employee.pod_id for employee in config.employees if employee.active and employee.pod_id}
    for pod_id in pods:
        pod_employees = [employee for employee in config.employees if employee.active and employee.pod_id == pod_id]
        if len(pod_employees) < 2:
            continue
        duties = []
        for employee in pod_employees:
            duty_count = 0
            for day in dates:
                entry = entry_for(employee.id, day)
                if entry and entry.status == "WORK" and (date.fromisoformat(day).weekday() == 6 or any(item.date == day and (item.scope == "GLOBAL" or any(process.brand_id == item.brand_id for process in config.processes for assignment in config.assignments if assignment.employee_id == employee.id and assignment.process_id == process.id)) for item in config.holidays)):
                    duty_count += 1
            duties.append(duty_count)
        if duties and max(duties) - min(duties) > 1:
            add("UNFAIR_DISTRIBUTION", dates[-1], f"Weekend and holiday duty differs by {max(duties) - min(duties)} day(s) in this pod.", "Weekend and holiday duty variance exceeds the one-day target.")
    return issues
