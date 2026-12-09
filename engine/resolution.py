from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date, timedelta
from .types import EngineConfig, Issue, RosterEntry
from .validate import validate


@dataclass
class Candidate:
    employee_id: str
    employee_name: str
    score: int
    reasons: list[str]
    costs_comp_off: bool
    action: str


def suggest_resolutions(issue: Issue, roster: list[RosterEntry], config: EngineConfig) -> list[Candidate]:
    if not issue.process_id:
        return []
    candidates: list[Candidate] = []
    for assignment in (item for item in config.assignments if item.process_id == issue.process_id):
        employee = next((item for item in config.employees if item.id == assignment.employee_id and item.active), None)
        if not employee or employee.id == issue.employee_id:
            continue
        status = next((entry.status for entry in roster if entry.employee_id == employee.id and entry.date == issue.date), None)
        if status in {"LEAVE", "COMPOFF"}:
            continue
        reasons = [f"Assigned to {issue.process_id}; process training is confirmed."]
        score = 50
        if assignment.role == "BACKUP":
            score += 25
            reasons.append("Already designated as a backup.")
        affected = next((item for item in config.employees if item.id == issue.employee_id), None)
        if affected and employee.pod_id and employee.pod_id == affected.pod_id:
            score += 15
            reasons.append("Same pod as the affected employee.")
        prior = [(date.fromisoformat(issue.date) - timedelta(days=offset)).isoformat() for offset in range(1, 7)]
        consecutive = 0
        for day in prior:
            if any(entry.employee_id == employee.id and entry.date == day and entry.status == "WORK" for entry in roster):
                consecutive += 1
            else:
                break
        score -= consecutive * 3
        reasons.append(f"Worked {consecutive} consecutive day(s) immediately before this date.")
        monday = (date.fromisoformat(issue.date) - timedelta(days=date.fromisoformat(issue.date).weekday())).isoformat()
        week_workload = sum(entry.employee_id == employee.id and entry.status == "WORK" and
                            monday <= entry.date < (date.fromisoformat(monday) + timedelta(days=7)).isoformat() for entry in roster)
        score -= week_workload
        reasons.append(f"Weekly workload is {week_workload} scheduled workday(s).")
        costs = status in {"WEEKLY_OFF", "HOLIDAY"}
        if costs:
            score -= 10
            reasons.append("Already off; applying cover costs 1 comp-off.")
        else:
            reasons.append("Available on this date." if status != "WORK" else "Already scheduled to work.")
        candidates.append(Candidate(employee.id, employee.name, score, reasons, costs, "SWAP_WEEKLY_OFF" if status == "WEEKLY_OFF" else "ASSIGN_WORK"))
    return sorted(candidates, key=lambda item: (-item.score, item.employee_name))


def apply_resolution(candidate: Candidate, issue: Issue, roster: list[RosterEntry], config: EngineConfig) -> dict[str, object]:
    target = next((entry for entry in roster if entry.employee_id == candidate.employee_id and entry.date == issue.date), None)
    if not target or target.locked or target.status in {"LEAVE", "COMPOFF"}:
        return {"entries": roster, "issues": validate(roster, config)}
    result = [RosterEntry(entry.employee_id, entry.date, "WORK", entry.locked, "RESOLUTION") if entry is target else entry for entry in roster]
    if target.status == "WEEKLY_OFF":
        day = date.fromisoformat(issue.date)
        monday = day - timedelta(days=day.weekday())
        alternatives = [entry for entry in roster if entry.employee_id == candidate.employee_id and
                       monday.isoformat() <= entry.date < (monday + timedelta(days=7)).isoformat() and
                       entry.status == "WORK" and not entry.locked]
        before_errors = sum(issue.severity == "ERROR" for issue in validate(roster, config))
        for alternative in sorted(alternatives, key=lambda item: item.date):
            trial = [RosterEntry(entry.employee_id, entry.date, "WEEKLY_OFF", entry.locked, "RESOLUTION") if entry.employee_id == candidate.employee_id and entry.date == alternative.date else entry for entry in result]
            if sum(issue.severity == "ERROR" for issue in validate(trial, config)) <= before_errors:
                result = trial
                break
    return {"entries": result, "issues": validate(result, config)}
