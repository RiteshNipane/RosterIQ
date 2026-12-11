from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from .types import EngineConfig, Issue, Metrics, PreferenceOutcome, RosterEntry
from .validate import EngineIndex, effective_working_by_day, validate

MAX_PREFERENCE_FAIRNESS_DROP = 8
MAX_PREFERENCE_IMPROVEMENT_MOVES = 80


def _key(employee_id: str, day: str) -> tuple[str, str]:
    return employee_id, day


def _eligible_sunday_holiday(idx: EngineIndex, employee_id: str) -> bool:
    hol_days = idx.emp_holiday_days.get(employee_id, set())
    req_days = idx.emp_required_days.get(employee_id, set())
    return any((idx.weekdays[day] == 6 or day in hol_days) and day in req_days for day in idx.dates)


def _pod_duty_stats(
    entries: dict[tuple[str, str], RosterEntry],
    config: EngineConfig,
    idx: EngineIndex,
) -> tuple[int, float, dict[str, int]]:
    duty_counts: dict[str, int] = {}
    for emp in config.employees:
        if not emp.active:
            continue
        emp_hols = idx.emp_holiday_days.get(emp.id, set())
        duty_counts[emp.id] = sum(
            1
            for day in idx.dates
            if (e := entries.get((emp.id, day))) and e.status == "WORK" and (idx.weekdays[day] == 6 or day in emp_hols)
        )

    pods = sorted({emp.pod_id for emp in config.employees if emp.active and emp.pod_id})
    max_spread = 0
    variance_penalty = 0.0
    for pod_id in pods:
        eligible = [
            emp.id
            for emp in config.employees
            if emp.active and emp.pod_id == pod_id and _eligible_sunday_holiday(idx, emp.id)
        ]
        if len(eligible) < 2:
            continue
        vals = [duty_counts[eid] for eid in eligible]
        spread = max(vals) - min(vals)
        max_spread = max(max_spread, spread)
        mean = sum(vals) / len(vals)
        variance_penalty += max(0, spread - 1) * 1000 + spread * 50 + sum((v - mean) ** 2 for v in vals)
    all_eligible = [duty_counts[e.id] for e in config.employees if e.active and _eligible_sunday_holiday(idx, e.id)]
    if all_eligible:
        variance_penalty += max(all_eligible) * 10 + sum(v * v for v in all_eligible) * 0.1
    return max_spread, variance_penalty, duty_counts


def calculate_metrics(
    entries: list[RosterEntry],
    config: EngineConfig,
    *,
    index: EngineIndex | None = None,
    history_entries: list[RosterEntry] | None = None,
) -> Metrics:
    idx = index or EngineIndex(config, history_entries)
    issues = validate(entries, config, index=idx)
    rows = {(entry.employee_id, entry.date): entry for entry in entries}

    required_count = met_count = 0
    for day in idx.dates:
        working_by_process, _ = effective_working_by_day(entries, idx, day)
        for process in idx.active_processes:
            minimum = idx.req_cache[(process.id, day)]
            if minimum <= 0:
                continue
            required_count += 1
            working = len(working_by_process[process.id])
            met_count += int(working >= minimum)

    weekly_offs: dict[str, int] = {}
    sundays: dict[str, int] = {}
    holidays: dict[str, int] = {}
    for employee in config.employees:
        emp_hols = idx.emp_holiday_days.get(employee.id, set())
        weekly_offs[employee.id] = sum(
            1 for day in idx.dates if (entry := rows.get((employee.id, day))) and entry.status == "WEEKLY_OFF"
        )
        sundays[employee.id] = sum(
            1
            for day in idx.dates
            if idx.weekdays[day] == 6 and (entry := rows.get((employee.id, day))) and entry.status == "WORK"
        )
        holidays[employee.id] = sum(
            1
            for day in idx.dates
            if day in emp_hols and (entry := rows.get((employee.id, day))) and entry.status == "WORK"
        )

    fairness = _fairness_score(rows, config, idx)
    outcomes = _preference_outcomes(entries, config, idx)
    opportunities = sum(outcome.opportunity for outcome in outcomes)
    honored = sum(outcome.opportunity and outcome.honored for outcome in outcomes)

    return Metrics(
        coverage_pct=100 if not required_count else round(met_count * 100 / required_count),
        error_count=sum(issue.severity == "ERROR" for issue in issues),
        warning_count=sum(issue.severity == "WARNING" for issue in issues),
        fairness_score=fairness,
        preference_satisfaction_pct=100 if not opportunities else round(honored * 100 / opportunities),
        weekly_off_counts=weekly_offs,
        sunday_duty_counts=sundays,
        holiday_duty_counts=holidays,
        comp_offs_owed=sum(issue.code == "COMPOFF_OWED" for issue in issues),
        preferred_offs_honored=honored,
        preference_opportunities=opportunities,
        preference_outcomes=outcomes,
    )


def _fairness_score(rows: dict[tuple[str, str], RosterEntry], config: EngineConfig, idx: EngineIndex) -> int:
    sundays = {
        employee.id: sum(
            1 for day in idx.dates
            if idx.weekdays[day] == 6
            and (entry := rows.get((employee.id, day))) is not None
            and entry.status == "WORK"
        )
        for employee in config.employees
    }
    holidays = {
        employee.id: sum(
            1 for day in idx.emp_holiday_days.get(employee.id, set())
            if (entry := rows.get((employee.id, day))) is not None and entry.status == "WORK"
        )
        for employee in config.employees
    }
    spreads: list[int] = []
    for pod_id in sorted({employee.pod_id for employee in config.employees if employee.active and employee.pod_id}):
        eligible = [
            employee.id for employee in config.employees
            if employee.active and employee.pod_id == pod_id and _eligible_sunday_holiday(idx, employee.id)
        ]
        if len(eligible) >= 2:
            combined = [sundays[employee_id] + holidays[employee_id] for employee_id in eligible]
            spreads.append(max(combined) - min(combined))
    if not spreads:
        eligible_all = [
            employee.id for employee in config.employees
            if employee.active and _eligible_sunday_holiday(idx, employee.id)
        ]
        if len(eligible_all) >= 2:
            combined = [sundays[employee_id] + holidays[employee_id] for employee_id in eligible_all]
            spreads.append(max(combined) - min(combined))
    return max(0, 100 - (max(spreads) if spreads else 0) * 12)


def _max_streak_if_off(
    entries: dict[tuple[str, str], RosterEntry],
    employee_id: str,
    candidate_day: str,
    dates_horizon: list[str],
    prior_streak: int = 0,
) -> int:
    streak = best = prior_streak
    for check_day in dates_horizon:
        working = check_day != candidate_day and entries[(employee_id, check_day)].status == "WORK"
        streak = streak + 1 if working else 0
        if streak > best:
            best = streak
    return best


def _respects_consecutive(
    entries: dict[tuple[str, str], RosterEntry],
    employee_id: str,
    max_consecutive: int,
    dates: list[str],
    prior_streak: int = 0,
) -> bool:
    streak = prior_streak
    for check_day in dates:
        if entries[(employee_id, check_day)].status == "WORK":
            streak += 1
            if streak > max_consecutive:
                return False
        else:
            streak = 0
    return True


def _hard_issue_keys(issues: list[Issue]) -> set[tuple[str, str, str | None, str | None]]:
    return {
        (issue.code, issue.date, issue.process_id, issue.employee_id)
        for issue in issues
        if issue.severity == "ERROR"
    }


def _preference_outcomes(
    roster: list[RosterEntry] | dict[tuple[str, str], RosterEntry],
    config: EngineConfig,
    idx: EngineIndex,
    *,
    explain: bool = True,
) -> list[PreferenceOutcome]:
    rows = roster if isinstance(roster, dict) else {(entry.employee_id, entry.date): entry for entry in roster}
    prefs = {preference.employee_id: preference for preference in config.preferences}
    outcomes: list[PreferenceOutcome] = []
    for employee in sorted((person for person in config.employees if person.active), key=lambda person: person.id):
        preference = prefs.get(employee.id)
        weekdays = sorted(set(preference.preferred_off_weekdays)) if preference else []
        for week_start, week_dates in sorted(idx.weeks.items()):
            preferred_dates = [day for day in week_dates if idx.weekdays[day] in weekdays]
            base = {
                "employee_id": employee.id,
                "employee_name": employee.name,
                "week_start": week_start,
                "preferred_weekdays": weekdays,
                "preferred_dates": preferred_dates,
            }
            if not weekdays:
                outcomes.append(PreferenceOutcome(**base, opportunity=False, honored=False, reason="NO_PREFERENCE"))
                continue
            if not preferred_dates or employee.weekly_offs_per_week <= 0:
                outcomes.append(PreferenceOutcome(**base, opportunity=False, honored=False, reason="NO_PREFERENCE_OPPORTUNITY"))
                continue

            preferred_entries = [rows.get((employee.id, day)) for day in preferred_dates]
            honored = any(entry is not None and entry.status == "WEEKLY_OFF" for entry in preferred_entries)
            if honored:
                outcomes.append(PreferenceOutcome(**base, opportunity=True, honored=True, reason="HONORED"))
                continue

            available = any(
                entry is not None and entry.status in {"WORK", "WEEKLY_OFF"}
                and (entry.status == "WEEKLY_OFF" or not entry.locked)
                for entry in preferred_entries
            )
            if available:
                reason = _preference_miss_reason(rows, employee.id, week_start, preferred_dates, config, idx) if explain else "PREFERENCE_VIOLATED"
                outcomes.append(PreferenceOutcome(**base, opportunity=True, honored=False, reason=reason))
                continue

            fixed = any(entry is not None and entry.status in {"LEAVE", "HOLIDAY", "COMPOFF"} for entry in preferred_entries)
            reason = "WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE" if fixed else "MANUAL_LOCKED"
            outcomes.append(PreferenceOutcome(**base, opportunity=False, honored=False, reason=reason))
    return outcomes


def _preference_totals(
    roster: list[RosterEntry] | dict[tuple[str, str], RosterEntry], config: EngineConfig, idx: EngineIndex,
) -> tuple[int, int]:
    outcomes = _preference_outcomes(roster, config, idx, explain=False)
    opportunities = sum(outcome.opportunity for outcome in outcomes)
    honored = sum(outcome.opportunity and outcome.honored for outcome in outcomes)
    return honored, opportunities


def _preference_miss_reason(
    entries: dict[tuple[str, str], RosterEntry],
    employee_id: str,
    week_start: str,
    preferred_dates: list[str],
    config: EngineConfig,
    idx: EngineIndex,
) -> str:
    employee = idx.people[employee_id]
    week_dates = idx.weeks[week_start]
    sources = [
        day for day in week_dates
        if (entry := entries.get((employee_id, day))) is not None
        and entry.status == "WEEKLY_OFF" and not entry.locked
    ]
    targets = [
        day for day in preferred_dates
        if (entry := entries.get((employee_id, day))) is not None
        and entry.status == "WORK" and not entry.locked
    ]
    if not sources:
        if any(
            (entry := entries.get((employee_id, day))) is not None
            and entry.status in {"LEAVE", "HOLIDAY", "COMPOFF"}
            for day in week_dates
        ):
            return "WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE"
        return "NO_WEEKLY_OFF_AVAILABLE"

    saw_streak = False
    saw_coverage = False
    saw_floater_cap = False
    saw_fairness = False
    before_fairness = _fairness_score(entries, config, idx)
    for target in targets:
        target_entry = entries[(employee_id, target)]
        for source in sources:
            source_entry = entries[(employee_id, source)]
            entries[(employee_id, target)] = RosterEntry(employee_id, target, "WEEKLY_OFF", False, target_entry.source)
            entries[(employee_id, source)] = RosterEntry(employee_id, source, "WORK", False, source_entry.source)
            if not _respects_consecutive(
                entries, employee_id, employee.max_consecutive_days, idx.dates, idx.prior_work_streak(employee_id),
            ):
                saw_streak = True
            else:
                _target_working, target_overcommitted = effective_working_by_day(list(entries.values()), idx, target)
                _source_working, source_overcommitted = effective_working_by_day(list(entries.values()), idx, source)
                if employee_id in source_overcommitted:
                    saw_floater_cap = True
                coverage_gaps = [
                    process for process in idx.active_processes
                    if idx.req_cache[(process.id, target)] > 0
                    and len(_target_working[process.id]) < idx.req_cache[(process.id, target)]
                ]
                if coverage_gaps:
                    saw_coverage = True
                    for process in coverage_gaps:
                        primary = [
                            assignment for assignment in idx.assignments_by_proc[process.id]
                            if assignment.role == "PRIMARY"
                        ]
                        if process.calendar_type == "ALL_365" and len(primary) == 1 and primary[0].employee_id == employee_id:
                            entries[(employee_id, target)] = target_entry
                            entries[(employee_id, source)] = source_entry
                            return "SOLE_OWNER_365_DAY"
                else:
                    fairness_delta = _fairness_score(entries, config, idx) - before_fairness
                    if fairness_delta < 0:
                        saw_fairness = True
                    else:
                        entries[(employee_id, target)] = target_entry
                        entries[(employee_id, source)] = source_entry
                        return "FAIRNESS_TRADEOFF"
            entries[(employee_id, target)] = target_entry
            entries[(employee_id, source)] = source_entry

    if saw_floater_cap:
        return "FLOATER_CAP_REACHED"
    if saw_streak:
        return "MAX_CONSECUTIVE_DAYS"
    if saw_fairness:
        return "FAIRNESS_TRADEOFF"
    if saw_coverage:
        return "COVERAGE_REQUIRED"
    return "COVERAGE_REQUIRED"


def _improve_preferred_weekly_offs(
    entries: dict[tuple[str, str], RosterEntry],
    config: EngineConfig,
    idx: EngineIndex,
    trace: list[str],
    *,
    preference_weight: float,
    fairness_weight: float,
) -> int:
    if preference_weight <= 0 or not config.preferences:
        return 0

    before_honored, before_opportunities = _preference_totals(entries, config, idx)
    current_issues = validate(sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id)), config, index=idx)
    current_hard = _hard_issue_keys(current_issues)
    baseline_fairness = _fairness_score(entries, config, idx)
    current_fairness = baseline_fairness
    accepted = 0

    for _ in range(MAX_PREFERENCE_IMPROVEMENT_MOVES):
        moved_this_round = False
        outcomes = _preference_outcomes(entries, config, idx, explain=False)
        for outcome in outcomes:
            if accepted >= MAX_PREFERENCE_IMPROVEMENT_MOVES:
                break
            if not outcome.opportunity or outcome.honored:
                continue
            proposals: list[tuple[float, int, str, str, str, str, int, set[tuple[str, str, str | None, str | None]], list[Issue]]] = []
            employee_id = outcome.employee_id
            for target in outcome.preferred_dates:
                target_entry = entries.get((employee_id, target))
                if not target_entry or target_entry.status != "WORK" or target_entry.locked:
                    continue
                for source in idx.weeks[outcome.week_start]:
                    source_entry = entries.get((employee_id, source))
                    if not source_entry or source_entry.status != "WEEKLY_OFF" or source_entry.locked:
                        continue
                    entries[(employee_id, target)] = RosterEntry(employee_id, target, "WEEKLY_OFF", False, target_entry.source)
                    entries[(employee_id, source)] = RosterEntry(employee_id, source, "WORK", False, source_entry.source)
                    employee = idx.people[employee_id]
                    respects_streak = _respects_consecutive(
                        entries, employee_id, employee.max_consecutive_days, idx.dates, idx.prior_work_streak(employee_id),
                    )
                    if respects_streak:
                        trial_issues = validate(
                            sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id)), config, index=idx,
                        )
                        trial_hard = _hard_issue_keys(trial_issues)
                        trial_fairness = _fairness_score(entries, config, idx)
                        if (
                            not (trial_hard - current_hard)
                            and trial_fairness >= baseline_fairness - MAX_PREFERENCE_FAIRNESS_DROP
                        ):
                            fairness_delta = trial_fairness - current_fairness
                            weighted_value = preference_weight * 10 + fairness_weight * fairness_delta
                            if weighted_value > 0:
                                proposals.append((
                                    weighted_value, fairness_delta, employee_id, outcome.week_start,
                                    target, source, trial_fairness, trial_hard, trial_issues,
                                ))
                    entries[(employee_id, target)] = target_entry
                    entries[(employee_id, source)] = source_entry

            if proposals:
                proposals.sort(key=lambda item: (-item[0], -item[1], item[2], item[3], item[4], item[5]))
                _value, _delta, employee_id, week_start, target, source, current_fairness, current_hard, _issues = proposals[0]
                target_entry = entries[(employee_id, target)]
                source_entry = entries[(employee_id, source)]
                entries[(employee_id, target)] = RosterEntry(employee_id, target, "WEEKLY_OFF", False, target_entry.source)
                entries[(employee_id, source)] = RosterEntry(employee_id, source, "WORK", False, source_entry.source)
                accepted += 1
                moved_this_round = True
                trace.append(f"Preference pass: moved {employee_id}'s weekly off from {source} to preferred day {target} (week of {week_start}).")
        if not moved_this_round:
            break
        if accepted >= MAX_PREFERENCE_IMPROVEMENT_MOVES:
            break

    after_honored, after_opportunities = _preference_totals(entries, config, idx)
    before_pct = 100 if not before_opportunities else round(before_honored * 100 / before_opportunities)
    after_pct = 100 if not after_opportunities else round(after_honored * 100 / after_opportunities)
    trace.append(
        f"Preference pass: {before_pct}% ({before_honored}/{before_opportunities}) → "
        f"{after_pct}% ({after_honored}/{after_opportunities}); {accepted} accepted move(s)."
    )
    return accepted


def generate_roster(
    config: EngineConfig,
    *,
    preference_weight: float = 1,
    fairness_weight: float = 1,
    history_entries: list[RosterEntry] | None = None,
) -> dict[str, object]:
    idx = EngineIndex(config, history_entries)
    entries: dict[tuple[str, str], RosterEntry] = {}
    trace: list[str] = []
    active = sorted((employee for employee in config.employees if employee.active), key=lambda employee: employee.id)

    # Layer 1: Fixed layer (approved leaves, comp-offs, non-working holidays)
    for employee in active:
        emp_hols = idx.emp_holiday_days.get(employee.id, set())
        emp_reqs = idx.emp_required_days.get(employee.id, set())
        for day in idx.dates:
            leave_type = idx.approved_leaves.get((employee.id, day))
            if leave_type:
                status = "COMPOFF" if leave_type == "COMPOFF" else "LEAVE"
            elif day in emp_hols and day not in emp_reqs:
                status = "HOLIDAY"
            else:
                status = "WORK"
            entries[_key(employee.id, day)] = RosterEntry(employee.id, day, status)  # type: ignore[arg-type]

    # Precompute capped effective working counts per (process_id, day).
    proc_working: dict[tuple[str, str], int] = defaultdict(int)
    for day in idx.dates:
        working_by_process, _ = effective_working_by_day(list(entries.values()), idx, day)
        for proc in idx.active_processes:
            proc_working[(proc.id, day)] = len(working_by_process[proc.id])

    # Track live Sunday+holiday duty counts per employee
    emp_duties: dict[str, int] = {
        emp.id: sum(
            1
            for day in idx.dates
            if entries[(emp.id, day)].status == "WORK"
            and (idx.weekdays[day] == 6 or day in idx.emp_holiday_days.get(emp.id, set()))
        )
        for emp in active
    }

    # Place closed-calendar employees first, then multi-process/shared, then floaters/backups
    def _emp_order_key(emp: object) -> tuple[int, str]:
        emp_id = emp.id  # type: ignore[attr-defined]
        assigns = idx.assignments_by_emp[emp_id]
        only_backup = bool(assigns) and all(a.role == "BACKUP" for a in assigns)
        open_sundays = sum(
            1 for day in idx.dates if idx.weekdays[day] == 6 and day in idx.emp_required_days.get(emp_id, set())
        )
        return (2 if only_backup else 1 if open_sundays > 0 else 0, emp_id)

    ordered_active = sorted(active, key=_emp_order_key)

    # Layer 2: Greedy weekly-off layer
    for employee in ordered_active:
        assignments = idx.assignments_by_emp[employee.id]
        only_backup = bool(assignments) and all(assignment.role == "BACKUP" for assignment in assignments)
        preference = idx.prefs_by_emp.get(employee.id)
        emp_hols = idx.emp_holiday_days.get(employee.id, set())
        emp_reqs = idx.emp_required_days.get(employee.id, set())
        elig_duties = [emp_duties[e.id] for e in active if e.pod_id == employee.pod_id and _eligible_sunday_holiday(idx, e.id)]
        target_duty = (sum(elig_duties) / len(elig_duties)) if elig_duties else 0.0

        week_list = list(idx.weeks.items())
        for week_idx, (monday, dates_in_week) in enumerate(week_list):
            horizon_end = idx.dates.index(dates_in_week[-1]) + 1
            dates_horizon = idx.dates[:horizon_end]
            candidates: list[tuple[float, str]] = []
            for day in dates_in_week:
                if entries[_key(employee.id, day)].status != "WORK":
                    continue
                current_entry = entries[_key(employee.id, day)]
                baseline_gap_processes = {
                    process.id for process in idx.active_processes
                    if proc_working[(process.id, day)] < idx.req_cache[(process.id, day)]
                }
                entries[_key(employee.id, day)] = RosterEntry(employee.id, day, "WEEKLY_OFF")
                trial_working, _ = effective_working_by_day(list(entries.values()), idx, day)
                trial_gap_processes = {
                    process.id for process in idx.active_processes
                    if len(trial_working[process.id]) < idx.req_cache[(process.id, day)]
                }
                entries[_key(employee.id, day)] = current_entry
                open_count = 0
                score = 0.0
                slack_sum = 0
                min_slack = 999
                neg_count = 0
                for assignment in assignments:
                    process = idx.processes.get(assignment.process_id)
                    if not process or not process.active:
                        continue
                    minimum = idx.req_cache.get((process.id, day), 0)
                    if not minimum:
                        continue
                    open_count += 1
                    slack_after = proc_working[(process.id, day)] - 1 - minimum
                    slack_sum += max(-8, min(8, slack_after))
                    if slack_after < min_slack:
                        min_slack = slack_after
                    if slack_after < 0:
                        neg_count += 1
                if open_count == 0:
                    score += 150
                else:
                    avg_slack = slack_sum / open_count
                    score += avg_slack * 8 + max(-8, min(4, min_slack)) * 6 - neg_count * 120
                weekday = idx.weekdays[day]
                if preference and weekday in preference.preferred_off_weekdays:
                    score += 14 * preference_weight
                if preference and weekday in preference.avoid_weekdays:
                    score += 8 * preference_weight
                if weekday == 6 or day in emp_hols:
                    # Reward Sunday/holiday off relative to pod peers and when working > 3 weekend/holiday days safely
                    elig_duties = [emp_duties[e.id] for e in active if e.pod_id == employee.pod_id and _eligible_sunday_holiday(idx, e.id)]
                    live_target = (sum(elig_duties) / len(elig_duties)) if elig_duties else 1.0
                    peer_excess = emp_duties[employee.id] - max(1.0, live_target)
                    overload_bonus = max(0, emp_duties[employee.id] - 3) * (2.0 if min_slack >= 0 else 0.0)
                    score += (peer_excess * 4 + overload_bonus) * fairness_weight
                if only_backup and weekday == 6 and any(idx.req_cache[(process.id, day)] > 0 for process in idx.active_processes):
                    # Keep shared floaters available for Sunday demand; their off days are spread to weekdays.
                    score -= 1_000_000

                prior_streak = idx.prior_work_streak(employee.id) if week_idx == 0 else 0
                trial_max = _max_streak_if_off(entries, employee.id, day, dates_horizon, prior_streak)
                if trial_max > employee.max_consecutive_days:
                    score -= 1000 * (trial_max - employee.max_consecutive_days)
                # Slight tiebreaker to space weekly offs evenly instead of clustering 2-3 days apart
                day_idx = idx.dates.index(day)
                streak_before = 0
                for back in range(day_idx - 1, -1, -1):
                    if entries[(employee.id, idx.dates[back])].status == "WORK":
                        streak_before += 1
                    else:
                        break
                if day_idx == 0:
                    streak_before = idx.prior_work_streak(employee.id)
                score += min(6, streak_before) * 0.4
                score -= len(trial_gap_processes - baseline_gap_processes) * 10000
                same_week_off_load = sum(
                    1 for candidate in entries.values()
                    if candidate.date == day and candidate.status == "WEEKLY_OFF"
                )
                score -= same_week_off_load * 10
                candidates.append((score, day))

            candidates.sort(key=lambda item: (-item[0], item[1]))
            prior_offs = idx.prior_weekly_offs(employee.id, monday)
            can_enforce_first_week = week_idx != 0 or idx.has_complete_first_week_history(employee.id, monday)
            wanted = max(0, min(len(dates_in_week), employee.weekly_offs_per_week - prior_offs)) if can_enforce_first_week else 0
            available_days = sum(
                1
                for day in dates_in_week
                if (employee.id, day) not in idx.approved_leaves
                and not (day in emp_hols and day not in emp_reqs)
            )
            wanted = min(wanted, available_days)

            placed = 0
            for score, day in candidates:
                if placed >= wanted:
                    break
                entries[_key(employee.id, day)] = RosterEntry(employee.id, day, "WEEKLY_OFF")
                effective, _ = effective_working_by_day(list(entries.values()), idx, day)
                for proc in idx.active_processes:
                    proc_working[(proc.id, day)] = len(effective[proc.id])
                if idx.weekdays[day] == 6 or day in emp_hols:
                    emp_duties[employee.id] = max(0, emp_duties[employee.id] - 1)
                placed += 1
                trace.append(f"{employee.name}: weekly off {day} (week {monday}); score {score:g}.")
            if placed < wanted:
                trace.append(f"{employee.name}: only {placed}/{wanted} weekly offs fit during week {monday}.")

    # Layer 3: Repair layer — (a) swap with teammate, (b) move to adjacent slack day, (c) assign backup, (d) record unresolved
    def _error_count() -> int:
        roster_list = sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id))
        return sum(issue.severity == "ERROR" for issue in validate(roster_list, config, index=idx))

    repairs = 0
    unresolved_logged: set[tuple[str, str]] = set()
    while repairs < 100:
        roster = sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id))
        issues = validate(roster, config, index=idx)
        baseline_errors = sum(issue.severity == "ERROR" for issue in issues)
        gap_keys = sorted(
            {
                (issue.date, issue.process_id)
                for issue in issues
                if issue.severity == "ERROR" and issue.process_id and issue.code in {"NO_COVERAGE", "UNDER_MIN_STAFF"}
            }
        )
        if not gap_keys:
            break

        applied_this_round = False
        for gap_day, process_id in gap_keys:
            day_obj = date.fromisoformat(gap_day)
            monday = (day_obj - timedelta(days=day_obj.weekday())).isoformat()
            week_dates = idx.weeks.get(monday, [])
            assignments = sorted(idx.assignments_by_proc[process_id], key=lambda item: (item.role != "BACKUP", item.employee_id))

            # (a) Swap weekly off with a teammate on the same process
            swap_done = False
            off_emps = [a.employee_id for a in assignments if (e := entries.get((a.employee_id, gap_day))) and e.status == "WEEKLY_OFF" and not e.locked]
            work_emps = [a.employee_id for a in assignments if (e := entries.get((a.employee_id, gap_day))) and e.status == "WORK" and not e.locked]
            for emp_a in off_emps:
                for emp_b in work_emps:
                    for other_day in week_dates:
                        if other_day == gap_day:
                            continue
                        ea_other = entries.get((emp_a, other_day))
                        eb_other = entries.get((emp_b, other_day))
                        if not ea_other or not eb_other or ea_other.locked or eb_other.locked:
                            continue
                        if ea_other.status == "WORK" and eb_other.status == "WEEKLY_OFF":
                            ea_gap = entries[(emp_a, gap_day)]
                            eb_gap = entries[(emp_b, gap_day)]
                            entries[(emp_a, gap_day)] = RosterEntry(emp_a, gap_day, "WORK", False, "RESOLUTION")
                            entries[(emp_a, other_day)] = RosterEntry(emp_a, other_day, "WEEKLY_OFF", False, "RESOLUTION")
                            entries[(emp_b, gap_day)] = RosterEntry(emp_b, gap_day, "WEEKLY_OFF", False, "RESOLUTION")
                            entries[(emp_b, other_day)] = RosterEntry(emp_b, other_day, "WORK", False, "RESOLUTION")
                            pa = idx.people[emp_a]
                            pb = idx.people[emp_b]
                            if (
                                _respects_consecutive(entries, emp_a, pa.max_consecutive_days, idx.dates, idx.prior_work_streak(emp_a))
                                and _respects_consecutive(entries, emp_b, pb.max_consecutive_days, idx.dates, idx.prior_work_streak(emp_b))
                                and _error_count() < baseline_errors
                            ):
                                repairs += 1
                                trace.append(f"Repair {repairs} (swap): {emp_a} covers {gap_day} and swaps off to {other_day} with {emp_b} on {process_id}.")
                                swap_done = True
                                applied_this_round = True
                                break
                            entries[(emp_a, gap_day)] = ea_gap
                            entries[(emp_a, other_day)] = ea_other
                            entries[(emp_b, gap_day)] = eb_gap
                            entries[(emp_b, other_day)] = eb_other
                    if swap_done:
                        break
                if swap_done:
                    break
            if swap_done:
                break

            # (b) Move PRIMARY weekly off to adjacent slack day, then (c) activate BACKUP/floater with slack
            moved = False
            for target_role in ("PRIMARY", "BACKUP"):
                role_assignments = [a for a in assignments if a.role == target_role]
                for assignment in role_assignments:
                    off_key = _key(assignment.employee_id, gap_day)
                    off_entry = entries.get(off_key)
                    if not off_entry or off_entry.status != "WEEKLY_OFF" or off_entry.locked:
                        continue
                    alternatives = sorted(
                        (
                            entries[(assignment.employee_id, d)]
                            for d in week_dates
                            if d != gap_day and entries[(assignment.employee_id, d)].status == "WORK" and not entries[(assignment.employee_id, d)].locked
                        ),
                        key=lambda entry: (abs((date.fromisoformat(entry.date) - day_obj).days), entry.date),
                    )
                    best_alt: RosterEntry | None = None
                    best_err = baseline_errors
                    emp_obj = idx.people[assignment.employee_id]
                    for alternative in alternatives:
                        entries[off_key] = RosterEntry(assignment.employee_id, gap_day, "WORK", False, "RESOLUTION")
                        entries[(assignment.employee_id, alternative.date)] = RosterEntry(assignment.employee_id, alternative.date, "WEEKLY_OFF", False, "RESOLUTION")
                        if _respects_consecutive(entries, assignment.employee_id, emp_obj.max_consecutive_days, idx.dates, idx.prior_work_streak(assignment.employee_id)):
                            trial_err = _error_count()
                            if trial_err < best_err:
                                best_err = trial_err
                                best_alt = alternative
                        entries[off_key] = off_entry
                        entries[(assignment.employee_id, alternative.date)] = alternative
                    if best_alt is not None:
                        entries[off_key] = RosterEntry(assignment.employee_id, gap_day, "WORK", False, "RESOLUTION")
                        entries[(assignment.employee_id, best_alt.date)] = RosterEntry(assignment.employee_id, best_alt.date, "WEEKLY_OFF", False, "RESOLUTION")
                        repairs += 1
                        kind = "move-primary" if target_role == "PRIMARY" else "backup-floater"
                        trace.append(f"Repair {repairs} ({kind}): moved {assignment.employee_id}'s weekly off from {gap_day} to {best_alt.date} to cover {process_id}.")
                        moved = True
                        applied_this_round = True
                        break
                if moved:
                    break
            if moved:
                break

            if (gap_day, process_id) not in unresolved_logged:
                unresolved_logged.add((gap_day, process_id))
                trace.append(f"Unresolved gap: {process_id} on {gap_day} could not be repaired without violating constraints.")

        if not applied_this_round:
            break

    # Layer 4: Bounded local-search fairness pass (never introduces a hard error)
    current_errors = _error_count()
    current_spread, current_var, duty_counts = _pod_duty_stats(entries, config, idx)
    if fairness_weight > 0:
        for _ in range(80):
            improved = False
            pods = sorted({emp.pod_id for emp in config.employees if emp.active and emp.pod_id})
            for pod_id in sorted(pods, key=lambda pid: -max((duty_counts[e.id] for e in config.employees if e.active and e.pod_id == pid and _eligible_sunday_holiday(idx, e.id)), default=0)):
                eligible = [
                    emp
                    for emp in config.employees
                    if emp.active and emp.pod_id == pod_id and _eligible_sunday_holiday(idx, emp.id)
                ]
                if len(eligible) < 2:
                    continue
                eligible_sorted = sorted(eligible, key=lambda e: (-duty_counts[e.id], e.id))
                high_emp = eligible_sorted[0]
                pod_spread = duty_counts[high_emp.id] - duty_counts[eligible_sorted[-1].id]
                if pod_spread <= 1 and duty_counts[high_emp.id] <= 4:
                    continue
                emp_hols = idx.emp_holiday_days.get(high_emp.id, set())
                for monday, week_dates in idx.weeks.items():
                    duty_days = [
                        d for d in week_dates
                        if entries[(high_emp.id, d)].status == "WORK"
                        and not entries[(high_emp.id, d)].locked
                        and (idx.weekdays[d] == 6 or d in emp_hols)
                    ]
                    off_days = [
                        d for d in week_dates
                        if entries[(high_emp.id, d)].status == "WEEKLY_OFF"
                        and not entries[(high_emp.id, d)].locked
                        and idx.weekdays[d] != 6
                        and d not in emp_hols
                    ]
                    for d_duty in duty_days:
                        for d_off in off_days:
                            old_duty = entries[(high_emp.id, d_duty)]
                            old_off = entries[(high_emp.id, d_off)]
                            entries[(high_emp.id, d_duty)] = RosterEntry(high_emp.id, d_duty, "WEEKLY_OFF", False, old_duty.source)
                            entries[(high_emp.id, d_off)] = RosterEntry(high_emp.id, d_off, "WORK", False, old_off.source)
                            if _respects_consecutive(entries, high_emp.id, high_emp.max_consecutive_days, idx.dates, idx.prior_work_streak(high_emp.id)):
                                new_err = _error_count()
                                new_spread, new_var, new_counts = _pod_duty_stats(entries, config, idx)
                                if new_err <= current_errors and (new_spread < current_spread or (new_spread == current_spread and new_var < current_var)):
                                    current_errors = new_err
                                    current_spread, current_var, duty_counts = new_spread, new_var, new_counts
                                    trace.append(f"Fairness pass: shifted {high_emp.id}'s weekly off from {d_off} to {d_duty} (pod {pod_id}).")
                                    improved = True
                                    break
                            entries[(high_emp.id, d_duty)] = old_duty
                            entries[(high_emp.id, d_off)] = old_off
                        if improved:
                            break
                    if improved:
                        break
                if improved:
                    break
            if not improved:
                break

    _improve_preferred_weekly_offs(
        entries, config, idx, trace,
        preference_weight=preference_weight,
        fairness_weight=fairness_weight,
    )
    if preference_weight <= 0:
        trace.append("Preference pass: disabled because the preference weight is zero.")

    roster = sorted(entries.values(), key=lambda entry: (entry.date, entry.employee_id))
    issues = validate(roster, config, index=idx)
    trace.append(
        f"Validation completed: {sum(issue.severity == 'ERROR' for issue in issues)} hard error(s), "
        f"{sum(issue.severity == 'WARNING' for issue in issues)} warning(s)."
    )
    return {
        "entries": roster,
        "unresolved_issues": issues,
        "metrics": calculate_metrics(roster, config, index=idx),
        "trace": trace,
    }
