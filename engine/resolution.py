from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from .types import EngineConfig, Issue, RosterEntry
from .validate import EngineIndex, validate


@dataclass
class Candidate:
    employee_id: str
    employee_name: str
    score: int
    reasons: list[str]
    costs_comp_off: bool
    action: str


def suggest_resolutions(
    issue: Issue,
    roster: list[RosterEntry],
    config: EngineConfig,
    *,
    history_entries: list[RosterEntry] | None = None,
) -> list[Candidate]:
    if not issue.process_id:
        return []
    idx = EngineIndex(config, history_entries)
    target_process = idx.processes.get(issue.process_id)
    entry_map = {(entry.employee_id, entry.date): entry.status for entry in [*(history_entries or []), *roster]}

    relevant_pods: set[str] = set()
    if issue.employee_id and issue.employee_id in idx.people and idx.people[issue.employee_id].pod_id:
        relevant_pods.add(idx.people[issue.employee_id].pod_id)  # type: ignore[arg-type]
    else:
        for assignment in idx.assignments_by_proc.get(issue.process_id, []):
            emp = idx.people.get(assignment.employee_id)
            if emp and emp.pod_id:
                relevant_pods.add(emp.pod_id)

    day_obj = date.fromisoformat(issue.date)
    prior = [(day_obj - timedelta(days=offset)).isoformat() for offset in range(1, 7)]
    monday = (day_obj - timedelta(days=day_obj.weekday())).isoformat()
    week_end = (date.fromisoformat(monday) + timedelta(days=7)).isoformat()

    def build_candidate(employee_id: str, *, is_assigned: bool, role: str | None) -> Candidate | None:
        employee = idx.people.get(employee_id)
        if not employee or not employee.active or employee.id == issue.employee_id:
            return None
        status = entry_map.get((employee.id, issue.date))
        if status in {"LEAVE", "COMPOFF"}:
            return None
        if (employee.id, issue.date) in idx.approved_leaves:
            return None

        reasons: list[str] = []
        score = 0
        if is_assigned:
            score += 50
            reasons.append(f"Assigned to {target_process.name if target_process else issue.process_id}; process training is confirmed.")
            if role == "BACKUP":
                score += 25
                reasons.append("Already designated as a backup.")
        else:
            same_skill = target_process is not None and any(
                proc.name == target_process.name for proc in idx.emp_processes.get(employee.id, [])
            )
            if not same_skill:
                return None
            score += 20
            reasons.append(f"Trained on {target_process.name} in another brand.")
            total_alloc = sum(a.allocation_pct for a in idx.assignments_by_emp.get(employee.id, []))
            if total_alloc >= 100:
                score -= 20
            else:
                reasons.append(f"Has allocation headroom ({100 - total_alloc}% free).")

        if employee.pod_id and employee.pod_id in relevant_pods:
            score += 15
            reasons.append("Same pod as the affected brand/employee.")

        consecutive = 0
        for day in prior:
            if entry_map.get((employee.id, day)) == "WORK":
                consecutive += 1
            else:
                break
        score -= consecutive * 3
        reasons.append(f"Worked {consecutive} consecutive day(s) immediately before this date.")

        week_workload = sum(
            1
            for entry in [*(history_entries or []), *roster]
            if entry.employee_id == employee.id and entry.status == "WORK" and monday <= entry.date < week_end
        )
        score -= week_workload
        reasons.append(f"Weekly workload is {week_workload} scheduled workday(s).")

        costs = status in {"WEEKLY_OFF", "HOLIDAY"}
        if is_assigned and status == "WORK":
            # Already working on this process does not add fresh coverage unless reassigned
            score -= 55
            reasons.append("Already scheduled to work; reassign or check capacity.")
        elif costs:
            score -= 10
            reasons.append("Currently off on this date; covering costs 1 comp-off.")
        else:
            reasons.append("Available on this date (no comp-off cost).")

        if issue.code == "SINGLE_POINT_OF_FAILURE" and not is_assigned:
            action = "ASSIGN_BACKUP"
        elif status == "WEEKLY_OFF":
            action = "SWAP_WEEKLY_OFF"
        else:
            action = "ASSIGN_WORK"

        return Candidate(employee.id, employee.name, score, reasons, costs, action)

    candidates: list[Candidate] = []
    seen_ids: set[str] = set()
    for assignment in idx.assignments_by_proc.get(issue.process_id, []):
        candidate = build_candidate(assignment.employee_id, is_assigned=True, role=assignment.role)
        if candidate:
            candidates.append(candidate)
            seen_ids.add(candidate.employee_id)

    effective_non_working = [c for c in candidates if entry_map.get((c.employee_id, issue.date)) != "WORK"]
    if issue.code == "SINGLE_POINT_OF_FAILURE" or len(effective_non_working) < 2:
        for employee in config.employees:
            if employee.id in seen_ids:
                continue
            candidate = build_candidate(employee.id, is_assigned=False, role=None)
            if candidate:
                candidates.append(candidate)
                seen_ids.add(candidate.employee_id)

    return sorted(candidates, key=lambda item: (-item.score, item.employee_name))


def apply_resolution(
    candidate: Candidate,
    issue: Issue,
    roster: list[RosterEntry],
    config: EngineConfig,
    *,
    history_entries: list[RosterEntry] | None = None,
) -> dict[str, object]:
    idx = EngineIndex(config, history_entries)
    target = next((entry for entry in roster if entry.employee_id == candidate.employee_id and entry.date == issue.date), None)
    if target and (target.locked or target.status in {"LEAVE", "COMPOFF"}):
        return {"entries": roster, "issues": validate(roster, config, index=idx, history_entries=history_entries)}

    if target is None:
        result = [*roster, RosterEntry(candidate.employee_id, issue.date, "WORK", False, "RESOLUTION")]
    else:
        result = [
            RosterEntry(entry.employee_id, entry.date, "WORK", entry.locked, "RESOLUTION") if entry is target else entry
            for entry in roster
        ]

    if target and target.status == "WEEKLY_OFF":
        day = date.fromisoformat(issue.date)
        monday = day - timedelta(days=day.weekday())
        week_end = monday + timedelta(days=7)
        alternatives = [
            entry
            for entry in roster
            if entry.employee_id == candidate.employee_id
            and monday.isoformat() <= entry.date < week_end.isoformat()
            and entry.date != issue.date
            and entry.status == "WORK"
            and not entry.locked
        ]
        before_errors = sum(err.severity == "ERROR" for err in validate(roster, config, index=idx, history_entries=history_entries))
        best_trial: list[RosterEntry] | None = None
        best_errors = before_errors
        for alternative in sorted(alternatives, key=lambda item: (abs((date.fromisoformat(item.date) - day).days), item.date)):
            trial = [
                RosterEntry(entry.employee_id, entry.date, "WEEKLY_OFF", entry.locked, "RESOLUTION")
                if entry.employee_id == candidate.employee_id and entry.date == alternative.date
                else entry
                for entry in result
            ]
            trial_errors = sum(err.severity == "ERROR" for err in validate(trial, config, index=idx, history_entries=history_entries))
            if trial_errors <= best_errors:
                best_errors = trial_errors
                best_trial = trial
                if trial_errors == 0:
                    break
        if best_trial is not None:
            result = best_trial

    result = sorted(result, key=lambda entry: (entry.date, entry.employee_id))
    return {"entries": result, "issues": validate(result, config, index=idx, history_entries=history_entries)}
