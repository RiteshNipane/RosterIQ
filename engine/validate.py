from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from .calendar import is_holiday_for_process, required_staff
from .types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Issue, Process, RosterEntry

ERRORS = {
    "NO_COVERAGE",
    "UNDER_MIN_STAFF",
    "LEAVE_BREAKS_COVERAGE",
    "DOUBLE_BOOKED",
    "ENTRY_CONFLICT",
    "MAX_CONSECUTIVE_EXCEEDED",
    "WEEKLY_OFF_MISSING",
}


def month_dates(month: str) -> list[str]:
    year_text, month_text = month.split("-")
    year, month_number = int(year_text), int(month_text)
    first = date(year, month_number, 1)
    next_month = date(year + (month_number == 12), month_number % 12 + 1, 1)
    return [(first + timedelta(days=offset)).isoformat() for offset in range((next_month - first).days)]


class EngineIndex:
    """Precomputed O(1) lookup structures for fast deterministic validation and scheduling."""

    def __init__(self, config: EngineConfig) -> None:
        self.dates = month_dates(config.month)
        self.date_set = set(self.dates)
        self.weekdays: dict[str, int] = {day: date.fromisoformat(day).weekday() for day in self.dates}
        self.people: dict[str, Employee] = {person.id: person for person in config.employees}
        self.processes: dict[str, Process] = {proc.id: proc for proc in config.processes}
        self.active_processes: list[Process] = [proc for proc in config.processes if proc.active]

        self.assignments_by_emp: dict[str, list[Assignment]] = defaultdict(list)
        self.assignments_by_proc: dict[str, list[Assignment]] = defaultdict(list)
        for assignment in config.assignments:
            self.assignments_by_emp[assignment.employee_id].append(assignment)
            emp = self.people.get(assignment.employee_id)
            if emp and emp.active:
                self.assignments_by_proc[assignment.process_id].append(assignment)

        self.rules_by_proc: dict[str, list[CoverageRule]] = defaultdict(list)
        for rule in config.coverage_rules:
            self.rules_by_proc[rule.process_id].append(rule)

        self.holidays_by_date: dict[str, list[Holiday]] = defaultdict(list)
        for holiday in config.holidays:
            self.holidays_by_date[holiday.date].append(holiday)

        self.approved_leaves: dict[tuple[str, str], str] = {}
        for leave in config.leaves:
            if leave.status != "APPROVED":
                continue
            for day in self.dates:
                if leave.date_from <= day <= leave.date_to:
                    self.approved_leaves[(leave.employee_id, day)] = leave.type

        self.prefs_by_emp = {pref.employee_id: pref for pref in config.preferences}

        self.req_cache: dict[tuple[str, str], int] = {}
        self.proc_holiday_cache: dict[tuple[str, str], bool] = {}
        self.first_required_day: dict[str, str | None] = {}
        for proc in self.active_processes:
            proc_rules = self.rules_by_proc[proc.id]
            first_day: str | None = None
            for day in self.dates:
                day_holidays = self.holidays_by_date.get(day, [])
                self.proc_holiday_cache[(proc.id, day)] = is_holiday_for_process(proc, day, day_holidays)
                min_needed = required_staff(
                    proc,
                    day,
                    day_holidays,
                    config.coverage_rules,
                    weekday=self.weekdays[day],
                    process_rules=proc_rules,
                )
                self.req_cache[(proc.id, day)] = min_needed
                if min_needed > 0 and first_day is None:
                    first_day = day
            self.first_required_day[proc.id] = first_day

        self.emp_processes: dict[str, list[Process]] = {}
        self.emp_holiday_days: dict[str, set[str]] = {}
        self.emp_required_days: dict[str, set[str]] = {}
        for emp in config.employees:
            procs = [self.processes[a.process_id] for a in self.assignments_by_emp[emp.id] if a.process_id in self.processes]
            self.emp_processes[emp.id] = procs
            hol_days: set[str] = set()
            req_days: set[str] = set()
            for day in self.dates:
                if any(self.proc_holiday_cache.get((p.id, day), is_holiday_for_process(p, day, self.holidays_by_date.get(day, []))) for p in procs):
                    hol_days.add(day)
                if any(self.req_cache.get((p.id, day), 0) > 0 for p in procs):
                    req_days.add(day)
            self.emp_holiday_days[emp.id] = hol_days
            self.emp_required_days[emp.id] = req_days

        self.weeks: dict[str, list[str]] = defaultdict(list)
        for day in self.dates:
            monday = date.fromisoformat(day) - timedelta(days=self.weekdays[day])
            self.weeks[monday.isoformat()].append(day)


def validate(roster: list[RosterEntry], config: EngineConfig, *, index: EngineIndex | None = None) -> list[Issue]:
    idx = index or EngineIndex(config)
    issues: list[Issue] = []

    def add(code: str, day: str, message: str, why: str, **fields: object) -> None:
        issues.append(
            Issue(
                code=code,  # type: ignore[arg-type]
                severity="ERROR" if code in ERRORS else "WARNING",
                date=day,
                message=message,
                why=why,
                **fields,  # type: ignore[arg-type]
            )
        )

    rows: dict[tuple[str, str], list[RosterEntry]] = defaultdict(list)
    primary_entry: dict[tuple[str, str], RosterEntry] = {}
    for entry in roster:
        key = (entry.employee_id, entry.date)
        rows[key].append(entry)
        if key not in primary_entry or entry.status == "WORK":
            primary_entry[key] = entry

    for (employee_id, day), entries in rows.items():
        statuses = {entry.status for entry in entries}
        if ("WORK" in statuses and len(statuses) > 1) or len(entries) > 1:
            add(
                "DOUBLE_BOOKED",
                day,
                "Employee has conflicting or duplicate roster entries.",
                "An employee can have only one roster status per date.",
                employee_id=employee_id,
            )
        leave_type = idx.approved_leaves.get((employee_id, day))
        if leave_type and any(entry.status == "WORK" for entry in entries):
            add(
                "ENTRY_CONFLICT",
                day,
                "Work entry conflicts with approved leave.",
                f"Approved {leave_type.lower()} blocks work on this date.",
                employee_id=employee_id,
                suggestions=["Keep the approved leave and assign a trained backup."],
            )

    for day in idx.dates:
        for employee in config.employees:
            entries = rows.get((employee.id, day))
            if not entries:
                continue
            holiday = day in idx.emp_holiday_days.get(employee.id, set())
            required = day in idx.emp_required_days.get(employee.id, set())
            has_work = any(entry.status == "WORK" for entry in entries)
            has_holiday = any(entry.status == "HOLIDAY" for entry in entries)
            if has_work and holiday and not required:
                add(
                    "ENTRY_CONFLICT",
                    day,
                    "Work entry conflicts with a non-working holiday.",
                    "None of this employee's assigned processes requires holiday coverage.",
                    employee_id=employee.id,
                )
            elif has_holiday and (not holiday or required):
                add(
                    "ENTRY_CONFLICT",
                    day,
                    "Holiday entry placed on a required or non-holiday date.",
                    "An assigned process requires coverage or no applicable holiday exists on this date.",
                    employee_id=employee.id,
                )
            if has_work and holiday and required:
                add(
                    "COMPOFF_OWED",
                    day,
                    f"{employee.name} holiday work creates a comp-off liability.",
                    "The employee is working because an assigned process requires coverage.",
                    employee_id=employee.id,
                    suggestions=["Record a comp-off on a future date."],
                )

        for process in idx.active_processes:
            minimum = idx.req_cache[(process.id, day)]
            if minimum <= 0:
                continue
            assignments = idx.assignments_by_proc[process.id]
            working_ids = {
                assignment.employee_id
                for assignment in assignments
                if (entry := primary_entry.get((assignment.employee_id, day))) and entry.status == "WORK"
            }
            common = {"brand_id": process.brand_id, "process_id": process.id}
            primaries = [a for a in assignments if a.role == "PRIMARY"]
            backups = [a for a in assignments if a.role == "BACKUP"]

            if not working_ids:
                backup_hints = [
                    f"{idx.people[b.employee_id].name} (backup, {primary_entry[(b.employee_id, day)].status if (b.employee_id, day) in primary_entry else 'unscheduled'})"
                    for b in backups[:2]
                    if b.employee_id in idx.people
                ]
                hint_text = (
                    f"Available backup options: {', '.join(backup_hints)}."
                    if backup_hints
                    else "Assign a trained backup or review the operating calendar."
                )
                add(
                    "NO_COVERAGE",
                    day,
                    f"{process.name} has no working assignee.",
                    "The process requires coverage, but nobody assigned is working.",
                    **common,
                    suggestions=[hint_text],
                )
            if len(working_ids) < minimum:
                add(
                    "UNDER_MIN_STAFF",
                    day,
                    f"{process.name} has {len(working_ids)} working assignee(s); {minimum} required.",
                    "Working staff is below the minimum coverage rule.",
                    **common,
                )
                absent_names = [
                    idx.people[a.employee_id].name
                    for a in assignments
                    if a.employee_id in idx.people
                    and (
                        (a.employee_id, day) in idx.approved_leaves
                        or ((pe := primary_entry.get((a.employee_id, day))) and pe.status in {"WEEKLY_OFF", "LEAVE", "COMPOFF"})
                    )
                ]
                if absent_names:
                    add(
                        "LEAVE_BREAKS_COVERAGE",
                        day,
                        f"{process.name} coverage is reduced by absence ({', '.join(absent_names[:2])}).",
                        "An assigned employee is unavailable on a required coverage day.",
                        **common,
                        suggestions=["Move a weekly off to a slack day or use a trained backup."],
                    )
            if len(primaries) == 1 and not backups and day == idx.first_required_day.get(process.id):
                add(
                    "SINGLE_POINT_OF_FAILURE",
                    day,
                    f"{process.name} has one assignee and no backup.",
                    "One absence can leave the process uncovered.",
                    **common,
                    suggestions=["Assign a trained backup, preferably in the same pod."],
                )
            if len(working_ids) == minimum:
                add(
                    "LOW_SLACK",
                    day,
                    f"{process.name} is at minimum coverage.",
                    "There is no spare working assignee to absorb an absence.",
                    **common,
                )

    for employee in config.employees:
        if not employee.active:
            continue
        emp_assignments = idx.assignments_by_emp[employee.id]
        allocation = sum(item.allocation_pct for item in emp_assignments)
        if allocation > 100:
            for day in idx.dates:
                entry = primary_entry.get((employee.id, day))
                if entry and entry.status == "WORK":
                    add(
                        "DOUBLE_BOOKED",
                        day,
                        f"{employee.name} has {allocation}% assigned allocation.",
                        "Process allocations exceed 100%.",
                        employee_id=employee.id,
                    )

        streak = 0
        for day in idx.dates:
            entry = primary_entry.get((employee.id, day))
            streak = streak + 1 if entry and entry.status == "WORK" else 0
            if streak == employee.max_consecutive_days + 1:
                add(
                    "MAX_CONSECUTIVE_EXCEEDED",
                    day,
                    f"{employee.name} works more than {employee.max_consecutive_days} consecutive days.",
                    "The configured consecutive-work limit was exceeded.",
                    employee_id=employee.id,
                )

        emp_hols = idx.emp_holiday_days.get(employee.id, set())
        emp_reqs = idx.emp_required_days.get(employee.id, set())
        for week_dates in idx.weeks.values():
            off_count = sum(
                1
                for day in week_dates
                if (entry := primary_entry.get((employee.id, day))) and entry.status == "WEEKLY_OFF"
            )
            if len(week_dates) < 7:
                available_days = sum(
                    1
                    for day in week_dates
                    if (employee.id, day) not in idx.approved_leaves
                    and not (day in emp_hols and day not in emp_reqs)
                )
                expected = min(employee.weekly_offs_per_week, available_days)
            else:
                expected = min(employee.weekly_offs_per_week, len(week_dates))
            if off_count < expected:
                add(
                    "WEEKLY_OFF_MISSING",
                    week_dates[-1],
                    f"{employee.name} has {off_count} weekly off(s); {expected} required.",
                    "The weekly-off rule is not met.",
                    employee_id=employee.id,
                )

        preference = idx.prefs_by_emp.get(employee.id)
        if preference:
            blocked_weekdays = set(preference.preferred_off_weekdays) | set(preference.avoid_weekdays)
            for day in idx.dates:
                entry = primary_entry.get((employee.id, day))
                if entry and entry.status == "WORK" and idx.weekdays[day] in blocked_weekdays:
                    add(
                        "PREFERENCE_VIOLATED",
                        day,
                        f"{employee.name}'s workday conflicts with a weekday preference.",
                        "This soft preference yields to required coverage.",
                        employee_id=employee.id,
                    )

    pods = sorted({employee.pod_id for employee in config.employees if employee.active and employee.pod_id})
    for pod_id in pods:
        pod_employees = [
            employee
            for employee in config.employees
            if employee.active and employee.pod_id == pod_id
        ]
        eligible = [
            employee
            for employee in pod_employees
            if any(
                (idx.weekdays[day] == 6 or day in idx.emp_holiday_days.get(employee.id, set()))
                and day in idx.emp_required_days.get(employee.id, set())
                for day in idx.dates
            )
        ]
        if len(eligible) < 2:
            continue
        duties: list[int] = []
        for employee in eligible:
            emp_hols = idx.emp_holiday_days.get(employee.id, set())
            duty_count = 0
            for day in idx.dates:
                entry = primary_entry.get((employee.id, day))
                if entry and entry.status == "WORK" and (idx.weekdays[day] == 6 or day in emp_hols):
                    duty_count += 1
            duties.append(duty_count)
        spread = max(duties) - min(duties)
        if spread > 1:
            add(
                "UNFAIR_DISTRIBUTION",
                idx.dates[-1],
                f"Weekend and holiday duty differs by {spread} day(s) in {pod_id}.",
                "Weekend and holiday duty variance among Sunday/holiday-eligible pod members exceeds the one-day target.",
                suggestions=["Swap a Sunday or holiday shift to a pod teammate with fewer duties."],
            )
    return issues
