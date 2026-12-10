from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from .calendar import is_holiday_for_process, required_staff
from .types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Issue, Process, RosterEntry

ERRORS = {
    "NO_COVERAGE", "UNDER_MIN_STAFF",
    "DOUBLE_BOOKED",
    "ENTRY_CONFLICT",
    "MAX_CONSECUTIVE_EXCEEDED",
    "WEEKLY_OFF_MISSING", "WEEKLY_OFF_EXCEEDED", "OVER_ALLOCATION",
}

MAX_BACKUP_ASSIGNMENTS_PER_DAY = 2


def month_dates(month: str) -> list[str]:
    year_text, month_text = month.split("-")
    year, month_number = int(year_text), int(month_text)
    first = date(year, month_number, 1)
    next_month = date(year + (month_number == 12), month_number % 12 + 1, 1)
    return [(first + timedelta(days=offset)).isoformat() for offset in range((next_month - first).days)]


class EngineIndex:
    """Precomputed O(1) lookup structures for fast deterministic validation and scheduling."""

    def __init__(self, config: EngineConfig, history_entries: list[RosterEntry] | None = None) -> None:
        self.dates = month_dates(config.month)
        self.date_set = set(self.dates)
        first_day = date.fromisoformat(self.dates[0])
        history_start = first_day - timedelta(days=6)
        self.history_entries = [
            entry for entry in (history_entries or [])
            if history_start.isoformat() <= entry.date < self.dates[0]
        ]
        self.history_by_employee_day = {(entry.employee_id, entry.date): entry for entry in self.history_entries}
        self.history_days = sorted({entry.date for entry in self.history_entries})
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
        self.history_weeks: dict[str, list[str]] = defaultdict(list)
        for day in self.dates:
            monday = date.fromisoformat(day) - timedelta(days=self.weekdays[day])
            self.weeks[monday.isoformat()].append(day)
        for day in self.history_days:
            history_day = date.fromisoformat(day)
            monday = history_day - timedelta(days=history_day.weekday())
            self.history_weeks[monday.isoformat()].append(day)

    def prior_weekly_offs(self, employee_id: str, monday: str) -> int:
        return sum(
            self.history_by_employee_day.get((employee_id, day), RosterEntry(employee_id, day, "WORK")).status == "WEEKLY_OFF"
            for day in self.history_weeks.get(monday, [])
        )

    def prior_work_streak(self, employee_id: str) -> int:
        streak = 0
        expected_day = date.fromisoformat(self.dates[0]) - timedelta(days=1)
        for offset in range(6):
            day = (expected_day - timedelta(days=offset)).isoformat()
            entry = self.history_by_employee_day.get((employee_id, day))
            if not entry or entry.status != "WORK":
                break
            streak += 1
        return streak

    def has_complete_first_week_history(self, employee_id: str, monday: str) -> bool:
        start = date.fromisoformat(monday)
        first_month_day = date.fromisoformat(self.dates[0])
        if start >= first_month_day:
            return True
        if not any(person_id == employee_id for person_id, _day in self.history_by_employee_day):
            return True
        return all(
            (employee_id, (start + timedelta(days=offset)).isoformat()) in self.history_by_employee_day
            for offset in range((first_month_day - start).days)
        )


def effective_working_by_day(
    roster: list[RosterEntry],
    index: EngineIndex,
    day: str,
) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    """Count primary staff and allocate each working backup to at most two processes per day."""
    rows = {(entry.employee_id, entry.date): entry for entry in roster}
    working: dict[str, set[str]] = {process.id: set() for process in index.active_processes}
    backups: dict[str, set[str]] = {process.id: set() for process in index.active_processes}
    for process in index.active_processes:
        for assignment in index.assignments_by_proc[process.id]:
            entry = rows.get((assignment.employee_id, day))
            if not entry or entry.status != "WORK":
                continue
            if assignment.role == "PRIMARY":
                working[process.id].add(assignment.employee_id)
            else:
                backups[process.id].add(assignment.employee_id)

    eligible: dict[str, set[str]] = defaultdict(set)
    for process_id, candidates in backups.items():
        if index.req_cache.get((process_id, day), 0) > 0:
            for employee_id in candidates:
                eligible[employee_id].add(process_id)

    allocated: dict[str, set[str]] = defaultdict(set)

    def augment(process_id: str, seen_people: set[str], seen_processes: set[str]) -> bool:
        if process_id in seen_processes:
            return False
        seen_processes.add(process_id)
        candidates = sorted(
            backups[process_id],
            key=lambda person: (len(eligible[person]), len(allocated[person]), person),
        )
        for person in candidates:
            if person in seen_people or person in working[process_id]:
                continue
            seen_people.add(person)
            if len(allocated[person]) < MAX_BACKUP_ASSIGNMENTS_PER_DAY:
                allocated[person].add(process_id)
                working[process_id].add(person)
                return True
            for old_process in sorted(allocated[person], key=lambda item: (len(backups[item]), item)):
                if augment(old_process, seen_people, seen_processes):
                    allocated[person].remove(old_process)
                    working[old_process].remove(person)
                    allocated[person].add(process_id)
                    working[process_id].add(person)
                    return True
        return False

    overcommitted: dict[str, set[str]] = defaultdict(set)
    for phase in ("coverage", "slack"):
        while True:
            deficits = {
                process.id: index.req_cache.get((process.id, day), 0) + (1 if phase == "slack" else 0) - len(working[process.id])
                for process in index.active_processes
            }
            deficits = {process_id: deficit for process_id, deficit in deficits.items() if deficit > 0}
            if not deficits:
                break
            ordered = sorted(deficits, key=lambda item: (len(backups[item]), -deficits[item], item))
            assigned_any = False
            for process_id in ordered:
                for _ in range(deficits[process_id]):
                    if not augment(process_id, set(), set()):
                        break
                    assigned_any = True
            if not assigned_any:
                if phase == "coverage":
                    for process_id in deficits:
                        if len(working[process_id]) >= index.req_cache.get((process_id, day), 0):
                            continue
                        for person in backups[process_id]:
                            if len(allocated[person]) >= MAX_BACKUP_ASSIGNMENTS_PER_DAY:
                                overcommitted[person].add(process_id)
                break

    return working, overcommitted


def validate(
    roster: list[RosterEntry], config: EngineConfig, *, index: EngineIndex | None = None,
    history_entries: list[RosterEntry] | None = None,
) -> list[Issue]:
    idx = index or EngineIndex(config, history_entries)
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

    low_slack_reported: set[str] = set()
    for day in idx.dates:
        working_by_process, overcommitted_by_employee = effective_working_by_day(roster, idx, day)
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
            working_ids = working_by_process[process.id]
            common = {"brand_id": process.brand_id, "process_id": process.id}
            primaries = [a for a in assignments if a.role == "PRIMARY"]
            backups = [a for a in assignments if a.role == "BACKUP"]

            absent_names = [
                idx.people[a.employee_id].name for a in assignments
                if a.employee_id in idx.people and (
                    (a.employee_id, day) in idx.approved_leaves
                    or ((entry := primary_entry.get((a.employee_id, day))) and entry.status in {"WEEKLY_OFF", "LEAVE", "COMPOFF"})
                )
            ]
            if len(working_ids) < minimum:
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
                    "NO_COVERAGE" if not working_ids else "UNDER_MIN_STAFF",
                    day,
                    f"{process.name} has {len(working_ids)} working assignee(s); {minimum} required."
                    + (f" Unavailable: {', '.join(absent_names[:2])}." if absent_names else ""),
                    "The process requires coverage, but the assigned primary staff and the floater's capped backup capacity do not meet the minimum.",
                    **common,
                    suggestions=[hint_text],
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
            if len(working_ids) == minimum and process.id not in low_slack_reported:
                low_slack_reported.add(process.id)
                add(
                    "LOW_SLACK",
                    day,
                    f"{process.name} has no spare working assignee on this date.",
                    "One monthly warning is shown for this process; daily required and working counts are available in the coverage view.",
                    **common,
                )

        for employee_id, affected_processes in overcommitted_by_employee.items():
            process_names = [idx.processes[pid].name for pid in sorted(affected_processes) if pid in idx.processes]
            add(
                "BACKUP_OVERCOMMITTED", day,
                f"{idx.people[employee_id].name} was needed for more than {MAX_BACKUP_ASSIGNMENTS_PER_DAY} backup processes: {', '.join(process_names[:4])}.",
                "A working floater can cover at most two backup processes on the same date; remaining backup demand is not counted as coverage.",
                employee_id=employee_id,
                suggestions=["Assign another trained backup or reduce simultaneous coverage demand."],
            )

    for employee in config.employees:
        if not employee.active:
            continue
        emp_assignments = idx.assignments_by_emp[employee.id]
        allocation = sum(item.allocation_pct for item in emp_assignments)
        if allocation > 100:
            active_day = next((day for day in idx.dates if (entry := primary_entry.get((employee.id, day))) and entry.status == "WORK"), idx.dates[0])
            add(
                "OVER_ALLOCATION", active_day,
                f"{employee.name} has {allocation}% assigned allocation.",
                "The employee's process allocations exceed their 100% capacity. The app has no shift-level schedule to justify overlapping assignments.",
                employee_id=employee.id,
            )

        streak = idx.prior_work_streak(employee.id)
        for day in idx.dates:
            entry = primary_entry.get((employee.id, day))
            streak = streak + 1 if entry and entry.status == "WORK" else 0
            if streak == employee.max_consecutive_days + 1 or (day == idx.dates[0] and idx.prior_work_streak(employee.id) > employee.max_consecutive_days):
                add(
                    "MAX_CONSECUTIVE_EXCEEDED",
                    day,
                    f"{employee.name} works more than {employee.max_consecutive_days} consecutive days.",
                    "The configured consecutive-work limit was exceeded.",
                    employee_id=employee.id,
                )

        emp_hols = idx.emp_holiday_days.get(employee.id, set())
        emp_reqs = idx.emp_required_days.get(employee.id, set())
        for monday, week_dates in idx.weeks.items():
            prior_offs = idx.prior_weekly_offs(employee.id, monday)
            off_count = sum(
                1
                for day in week_dates
                if (entry := primary_entry.get((employee.id, day))) and entry.status == "WEEKLY_OFF"
            )
            first_week = monday == next(iter(idx.weeks))
            last_day = date.fromisoformat(week_dates[-1])
            complete_week = last_day.weekday() == 6
            complete_history = first_week and idx.has_complete_first_week_history(employee.id, monday)
            if first_week and complete_history:
                available_days = sum(
                    1
                    for day in idx.history_weeks.get(monday, []) + week_dates
                    if (employee.id, day) not in idx.approved_leaves
                    and not (day in emp_hols and day not in emp_reqs)
                )
                expected = min(employee.weekly_offs_per_week, available_days)
            elif first_week:
                expected = 0
            elif not complete_week:
                expected = 0
            else:
                expected = employee.weekly_offs_per_week
            if off_count + prior_offs < expected:
                add(
                    "WEEKLY_OFF_MISSING",
                    week_dates[-1],
                    f"{employee.name} has {off_count + prior_offs} weekly off(s); {expected} required in the full calendar week.",
                    "The weekly-off rule is not met.",
                    employee_id=employee.id,
                )
            if off_count + prior_offs > employee.weekly_offs_per_week:
                add(
                    "WEEKLY_OFF_EXCEEDED", week_dates[-1],
                    f"{employee.name} has {off_count + prior_offs} weekly off(s); {employee.weekly_offs_per_week} allowed in this calendar week.",
                    "The boundary history and current month together contain too many weekly offs.",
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
