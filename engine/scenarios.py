from __future__ import annotations

from collections import Counter
from dataclasses import replace
from datetime import date
from typing import Any

from .types import EngineConfig, Issue, Leave, RosterEntry
from .validate import EngineIndex, effective_working_by_day, validate


def _status_map(roster: list[RosterEntry]) -> dict[tuple[str, str], str]:
    return {(entry.employee_id, entry.date): entry.status for entry in roster}


def _with_absence(roster: list[RosterEntry], config: EngineConfig, employee_id: str, day: str) -> tuple[list[RosterEntry], EngineConfig]:
    """Build an isolated preview of an absence; caller-owned inputs are never changed."""
    changed = False
    entries: list[RosterEntry] = []
    for entry in roster:
        if entry.employee_id == employee_id and entry.date == day:
            entries.append(replace(entry, status="LEAVE", locked=False, source="MANUAL"))
            changed = True
        else:
            entries.append(entry)
    if not changed:
        entries.append(RosterEntry(employee_id, day, "LEAVE", source="MANUAL"))
    has_leave = any(
        leave.employee_id == employee_id and leave.status == "APPROVED" and leave.date_from <= day <= leave.date_to
        for leave in config.leaves
    )
    next_config = config if has_leave else replace(
        config,
        leaves=[*config.leaves, Leave(employee_id, day, day, "PLANNED", "APPROVED")],
    )
    return entries, next_config


def _issue_key(issue: Issue) -> tuple[str, str, str | None, str | None, str]:
    return issue.code, issue.date, issue.process_id, issue.employee_id, issue.message


def _new_issues(before: list[Issue], after: list[Issue]) -> list[Issue]:
    old = Counter(_issue_key(issue) for issue in before)
    result: list[Issue] = []
    for issue in after:
        key = _issue_key(issue)
        if old[key]:
            old[key] -= 1
        else:
            result.append(issue)
    return result


def find_scenarios(config: EngineConfig, roster: list[RosterEntry]) -> dict[str, dict[str, Any]]:
    """Choose deterministic demo dates from the actual roster and requirements."""
    idx = EngineIndex(config)
    statuses = _status_map(roster)
    sunday = next((
        day for day in idx.dates
        if date.fromisoformat(day).weekday() == 6
        and statuses.get(("e01", day)) == "WORK"
        and any(a.employee_id == "e01" and a.process_id == "p01-cs" and a.role == "PRIMARY" for a in config.assignments)
        and idx.processes.get("p01-cs") is not None
        and idx.processes["p01-cs"].calendar_type == "ALL_365"
        and any(a.process_id == "p01-cs" and a.role == "BACKUP" and idx.people.get(a.employee_id) and idx.people[a.employee_id].active for a in config.assignments)
    ), None)
    single_owner = {
        "employee_id": "e01", "employee_name": idx.people.get("e01").name if idx.people.get("e01") else "Aarav Mehta",
        "brand_id": "b01", "brand_name": "Aster Home", "process_id": "p01-cs", "process_name": idx.processes["p01-cs"].name if idx.processes.get("p01-cs") else "Customer Support",
        "date": sunday, "note": "The primary owner is scheduled to work on this Sunday; trained backup assignments remain visible in the capacity check. Applying the absence shows whether backup capacity keeps coverage met."
    } if sunday else {}

    three_employee_monday = None
    target_ids = ["e21", "e22", "e23"]
    for day in idx.dates:
        if date.fromisoformat(day).weekday() != 0 or idx.req_cache.get(("p21-ndr", day), 0) != 2:
            continue
        if all(statuses.get((employee_id, day)) == "WORK" for employee_id in target_ids):
            three_employee_monday = {
                "brand_id": "b21", "brand_name": "Aurum Beauty", "process_id": "p21-ndr",
                "date": day, "employee_ids": target_ids,
                "employee_names": [idx.people[employee_id].name for employee_id in target_ids],
                "note": "Three trained employees are scheduled to work; NDR requires two on Mondays."
            }
            break

    multi_brand = None
    for employee in config.employees:
        assigned_brands = sorted({idx.processes[a.process_id].brand_id for a in idx.assignments_by_emp[employee.id] if a.process_id in idx.processes})
        if len(assigned_brands) < 2:
            continue
        assigned_process_ids = {assignment.process_id for assignment in idx.assignments_by_emp[employee.id]}
        for day in idx.dates:
            if statuses.get((employee.id, day)) != "WORK":
                continue
            after_roster, after_config = _with_absence(roster, config, employee.id, day)
            after_working, _overcommitted = effective_working_by_day(after_roster, idx, day)
            has_gap = any(
                idx.req_cache.get((process_id, day), 0) > len(after_working.get(process_id, set()))
                for process_id in assigned_process_ids
            )
            if not has_gap:
                continue
            multi_brand = {
                "employee_id": employee.id, "employee_name": employee.name,
                "brand_ids": assigned_brands, "date": day,
                "note": "This employee is assigned across multiple brands. The selected date is a sale-week coverage risk; inspect every affected process before applying the absence."
            }
            break
        if multi_brand:
            break

    return {"single_owner_sunday": single_owner, "three_employee_monday": three_employee_monday or {}, "multi_brand_absence": multi_brand or {}}


def absence_impact(
    roster: list[RosterEntry], config: EngineConfig, employee_id: str, day: str,
    *, history_entries: list[RosterEntry] | None = None,
    before_issues: list[Issue] | None = None, created_issues: list[Issue] | None = None,
) -> list[dict[str, Any]]:
    """Return all assigned process-day effects of one employee's absence."""
    idx = EngineIndex(config)
    person = idx.people.get(employee_id)
    if not person:
        raise ValueError(f"Unknown employee: {employee_id}")
    after_roster, after_config = _with_absence(roster, config, employee_id, day)
    previous_issues = before_issues if before_issues is not None else validate(roster, config, history_entries=history_entries)
    changed_issues = created_issues if created_issues is not None else _new_issues(
        previous_issues, validate(after_roster, after_config, history_entries=history_entries)
    )
    idx_after = EngineIndex(after_config)
    before_working, _before_overcommitted = effective_working_by_day(roster, idx, day)
    after_working, _after_overcommitted = effective_working_by_day(after_roster, idx_after, day)
    status_map = _status_map(roster)
    impacts: list[dict[str, Any]] = []
    assignments = sorted(idx.assignments_by_emp.get(employee_id, []), key=lambda item: (idx.processes[item.process_id].brand_id, item.process_id, item.role))
    for assignment in assignments:
        process = idx.processes.get(assignment.process_id)
        if not process or not process.active:
            continue
        required = idx.req_cache.get((process.id, day), 0)
        if required <= 0:
            continue
        before_people = sorted(before_working.get(process.id, set()))
        after_people = sorted(after_working.get(process.id, set()))
        created = [issue.code for issue in changed_issues if issue.date == day and issue.process_id == process.id]
        impacts.append({
            "brand_id": process.brand_id,
            "process_id": process.id, "process_name": process.name, "role": assignment.role,
            "date": day, "required": required,
            "working_before": len(before_people), "working_before_employee_ids": before_people,
            "working_after": len(after_people), "working_after_employee_ids": after_people,
            "employee_status_before": status_map.get((employee_id, day)),
            "issue_codes_created": sorted(set(created)),
        })
    return impacts


def evaluate_brand_capacity(roster: list[RosterEntry], config: EngineConfig, brand_id: str, employee_id: str, day: str) -> dict[str, Any]:
    """Evaluate each required process in a brand after one simulated absence."""
    idx = EngineIndex(config)
    if employee_id not in idx.people:
        raise ValueError(f"Unknown employee: {employee_id}")
    brand_processes = [process for process in idx.active_processes if process.brand_id == brand_id]
    if not brand_processes:
        raise ValueError(f"Unknown brand or brand has no active processes: {brand_id}")
    after_roster, after_config = _with_absence(roster, config, employee_id, day)
    idx_after = EngineIndex(after_config)
    before_working, _before_overcommitted = effective_working_by_day(roster, idx, day)
    after_working, _after_overcommitted = effective_working_by_day(after_roster, idx_after, day)
    statuses = _status_map(roster)
    per_process: list[dict[str, Any]] = []
    for process in brand_processes:
        required = idx.req_cache.get((process.id, day), 0)
        before_people = sorted(before_working.get(process.id, set())) if required else []
        after_people = sorted(after_working.get(process.id, set())) if required else []
        coverers: list[dict[str, Any]] = []
        for assignment in idx.assignments_by_proc.get(process.id, []):
            candidate = idx.people.get(assignment.employee_id)
            if not candidate or candidate.id == employee_id:
                continue
            current_status = statuses.get((candidate.id, day))
            costs_comp_off = current_status in {"WEEKLY_OFF", "HOLIDAY"}
            can_cover = candidate.id in after_people
            if not can_cover and costs_comp_off and (candidate.id, day) not in idx.approved_leaves:
                changed = [replace(entry, status="WORK", source="RESOLUTION") if entry.employee_id == candidate.id and entry.date == day else entry for entry in after_roster]
                if not any(entry.employee_id == candidate.id and entry.date == day for entry in after_roster):
                    changed.append(RosterEntry(candidate.id, day, "WORK", source="RESOLUTION"))
                candidate_working, _candidate_overcommitted = effective_working_by_day(changed, idx_after, day)
                can_cover = len(candidate_working.get(process.id, set())) >= required
            coverers.append({
                "employee_id": candidate.id, "employee_name": candidate.name, "role": assignment.role,
                "current_status": current_status or "UNSCHEDULED", "costs_comp_off": costs_comp_off,
                "can_cover": can_cover,
            })
        if required == 0 or len(after_people) >= required:
            verdict = "CAN_COVER"
        elif any(item["can_cover"] and item["costs_comp_off"] for item in coverers):
            verdict = "CAN_COVER_WITH_COST"
        else:
            verdict = "CANNOT_COVER"
        if verdict == "CAN_COVER":
            explanation = f"{len(after_people)} working assignee(s) remain for {required} required after the absence."
        elif verdict == "CAN_COVER_WITH_COST":
            names = ", ".join(item["employee_name"] for item in coverers if item["can_cover"] and item["costs_comp_off"])
            explanation = f"Coverage needs {names} to work an off day, creating a comp-off cost."
        else:
            explanation = f"Only {len(after_people)} working assignee(s) remain for {required} required; no assigned available cover can close the gap."
        per_process.append({
            "process_id": process.id, "process_name": process.name, "date": day,
            "required": required, "working_before": len(before_people), "working_before_employee_ids": before_people,
            "working_after_absence": len(after_people), "working_after_employee_ids": after_people,
            "who_can_cover": coverers, "verdict": verdict, "explanation": explanation,
        })
    verdicts = {item["verdict"] for item in per_process if item["required"] > 0}
    brand_verdict = "CANNOT_COVER" if "CANNOT_COVER" in verdicts else "CAN_COVER_WITH_COST" if "CAN_COVER_WITH_COST" in verdicts else "CAN_COVER"
    deficient = sum(item["verdict"] == "CANNOT_COVER" for item in per_process)
    costly = sum(item["verdict"] == "CAN_COVER_WITH_COST" for item in per_process)
    if brand_verdict == "CANNOT_COVER":
        sentence = f"{deficient} required process(es) in this brand would fall below minimum after {idx.people[employee_id].name}'s absence."
    elif brand_verdict == "CAN_COVER_WITH_COST":
        sentence = f"Coverage remains possible, with off-day work and comp-off cost in {costly} process(es)."
    else:
        sentence = f"All required processes in this brand retain their minimum coverage after {idx.people[employee_id].name}'s absence."
    return {"brand_id": brand_id, "employee_id": employee_id, "employee_name": idx.people[employee_id].name, "date": day, "verdict": brand_verdict, "explanation": sentence, "processes": per_process}


def preview_absence(
    roster: list[RosterEntry], config: EngineConfig, employee_id: str, day: str,
    *, history_entries: list[RosterEntry] | None = None,
) -> dict[str, Any]:
    """Provide an immutable what-if preview, including capacity, gaps and ranked resolutions."""
    idx = EngineIndex(config)
    if employee_id not in idx.people:
        raise ValueError(f"Unknown employee: {employee_id}")
    after_roster, after_config = _with_absence(roster, config, employee_id, day)
    before_issues = validate(roster, config, history_entries=history_entries)
    after_issues = validate(after_roster, after_config, history_entries=history_entries)
    created = _new_issues(before_issues, after_issues)
    impacts = absence_impact(
        roster, config, employee_id, day, history_entries=history_entries,
        before_issues=before_issues, created_issues=created,
    )
    brand_ids = sorted({item["brand_id"] for item in impacts})
    capacities = [evaluate_brand_capacity(roster, config, brand_id, employee_id, day) for brand_id in brand_ids]
    primary_gaps = []
    for process_id in sorted({item.process_id for item in idx.assignments_by_emp.get(employee_id, []) if item.role == "PRIMARY"}):
        primaries = [item for item in idx.assignments_by_proc.get(process_id, []) if item.role == "PRIMARY"]
        if len(primaries) == 1 and primaries[0].employee_id == employee_id and idx.req_cache.get((process_id, day), 0) > 0:
            process = idx.processes[process_id]
            primary_gaps.append({"brand_id": process.brand_id, "process_id": process_id, "process_name": process.name, "date": day, "employee_id": employee_id})
    resolutions = []
    for issue in created:
        if issue.severity == "ERROR" and issue.process_id:
            from .resolution import suggest_resolutions
            resolutions.append({"issue": issue, "candidates": suggest_resolutions(issue, after_roster, after_config, history_entries=history_entries)})
    return {
        "employee_id": employee_id, "employee_name": idx.people[employee_id].name, "date": day,
        "primary_gaps": primary_gaps,
        "issues_created": created,
        "brand_capacity": capacities,
        "blast_radius": impacts,
        "resolutions": resolutions,
    }
