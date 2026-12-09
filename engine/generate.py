from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from .types import EngineConfig, Metrics, RosterEntry
from .validate import EngineIndex, validate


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
) -> Metrics:
    idx = index or EngineIndex(config)
    issues = validate(entries, config, index=idx)
    rows = {(entry.employee_id, entry.date): entry for entry in entries}

    required_count = met_count = 0
    for process in idx.active_processes:
        assignments = idx.assignments_by_proc[process.id]
        for day in idx.dates:
            minimum = idx.req_cache[(process.id, day)]
            if minimum <= 0:
                continue
            required_count += 1
            working = sum(
                1
                for assignment in assignments
                if (entry := rows.get((assignment.employee_id, day))) and entry.status == "WORK"
            )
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

    pods = sorted({emp.pod_id for emp in config.employees if emp.active and emp.pod_id})
    spreads: list[int] = []
    for pod_id in pods:
        eligible = [
            emp.id
            for emp in config.employees
            if emp.active and emp.pod_id == pod_id and _eligible_sunday_holiday(idx, emp.id)
        ]
        if len(eligible) >= 2:
            combined = [sundays[eid] + holidays[eid] for eid in eligible]
            spreads.append(max(combined) - min(combined))
    if not spreads:
        eligible_all = [emp.id for emp in config.employees if emp.active and _eligible_sunday_holiday(idx, emp.id)]
        if len(eligible_all) >= 2:
            combined = [sundays[eid] + holidays[eid] for eid in eligible_all]
            spreads.append(max(combined) - min(combined))
    max_spread = max(spreads) if spreads else 0
    fairness = max(0, 100 - max_spread * 12)

    checks = matches = 0
    for preference in config.preferences:
        pref_off = set(preference.preferred_off_weekdays)
        avoid = set(preference.avoid_weekdays)
        for day in idx.dates:
            weekday = idx.weekdays[day]
            should_off = weekday in pref_off
            should_avoid = weekday in avoid
            if should_off or should_avoid:
                checks += 1
                entry = rows.get((preference.employee_id, day))
                matches += int(
                    (should_off and entry is not None and entry.status == "WEEKLY_OFF")
                    or (should_avoid and (entry is None or entry.status != "WORK"))
                )

    return Metrics(
        coverage_pct=100 if not required_count else round(met_count * 100 / required_count),
        error_count=sum(issue.severity == "ERROR" for issue in issues),
        warning_count=sum(issue.severity == "WARNING" for issue in issues),
        fairness_score=fairness,
        preference_satisfaction_pct=100 if not checks else round(matches * 100 / checks),
        weekly_off_counts=weekly_offs,
        sunday_duty_counts=sundays,
        holiday_duty_counts=holidays,
        comp_offs_owed=sum(issue.code == "COMPOFF_OWED" for issue in issues),
    )


def _max_streak_if_off(
    entries: dict[tuple[str, str], RosterEntry],
    employee_id: str,
    candidate_day: str,
    dates_horizon: list[str],
) -> int:
    streak = best = 0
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
) -> bool:
    streak = 0
    for check_day in dates:
        if entries[(employee_id, check_day)].status == "WORK":
            streak += 1
            if streak > max_consecutive:
                return False
        else:
            streak = 0
    return True


def generate_roster(
    config: EngineConfig,
    *,
    preference_weight: float = 1,
    fairness_weight: float = 1,
) -> dict[str, object]:
    idx = EngineIndex(config)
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

    # Precompute live working counts per (process_id, day)
    proc_working: dict[tuple[str, str], int] = defaultdict(int)
    for proc in idx.active_processes:
        for day in idx.dates:
            proc_working[(proc.id, day)] = sum(
                1
                for a in idx.assignments_by_proc[proc.id]
                if entries[(a.employee_id, day)].status == "WORK"
            )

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

                trial_max = _max_streak_if_off(entries, employee.id, day, dates_horizon)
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
                score += min(6, streak_before) * 0.4
                candidates.append((score, day))

            candidates.sort(key=lambda item: (-item[0], item[1]))
            wanted = max(0, min(len(dates_in_week), employee.weekly_offs_per_week))
            if len(dates_in_week) < 7:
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
                for a in assignments:
                    if a.process_id in idx.processes and idx.processes[a.process_id].active:
                        proc_working[(a.process_id, day)] -= 1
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
                                _respects_consecutive(entries, emp_a, pa.max_consecutive_days, idx.dates)
                                and _respects_consecutive(entries, emp_b, pb.max_consecutive_days, idx.dates)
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
                        if _respects_consecutive(entries, assignment.employee_id, emp_obj.max_consecutive_days, idx.dates):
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
                            if _respects_consecutive(entries, high_emp.id, high_emp.max_consecutive_days, idx.dates):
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
