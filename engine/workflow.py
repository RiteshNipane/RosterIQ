from __future__ import annotations

from collections import defaultdict
from .types import Issue, RosterEntry, entry_from_dict


def publish_blockers(issues: list[Issue]) -> list[Issue]:
    """Hard errors that stop a roster from being published."""
    return [issue for issue in issues if issue.severity == "ERROR"]


def can_publish(issues: list[Issue]) -> bool:
    return not publish_blockers(issues)


def _as_entries(value: object) -> list[RosterEntry]:
    if not isinstance(value, list) or not value:
        return []
    if isinstance(value[0], RosterEntry):
        return list(value)  # type: ignore[arg-type]
    return [entry_from_dict(item) for item in value]  # type: ignore[arg-type]


def _people(value: object) -> dict[str, tuple[str, str | None]]:
    people: dict[str, tuple[str, str | None]] = {}
    if not isinstance(value, list):
        return people
    for row in value:
        if isinstance(row, dict):
            employee_id = str(row.get("id", ""))
            pod_id = row.get("pod_id", row.get("podId"))
            people[employee_id] = (str(row.get("name", employee_id)), str(pod_id) if pod_id else None)
        else:
            employee_id = str(getattr(row, "id"))
            pod_id = getattr(row, "pod_id", None)
            people[employee_id] = (str(getattr(row, "name", employee_id)), str(pod_id) if pod_id else None)
    return people


def _leads(pods: object) -> dict[str, str]:
    leads: dict[str, str] = {}
    if not isinstance(pods, list):
        return leads
    for pod in pods:
        if isinstance(pod, dict):
            leads[str(pod.get("id"))] = str(pod.get("lead_employee_id") or pod.get("leadEmployeeId") or "")
    return leads


def _changes(before: list[RosterEntry], after: list[RosterEntry]) -> dict[str, list[str]]:
    previous = {(entry.employee_id, entry.date): entry.status for entry in before}
    current = {(entry.employee_id, entry.date): entry.status for entry in after}
    changed: dict[str, list[str]] = defaultdict(list)
    for employee_id, day in sorted(set(previous) | set(current)):
        if previous.get((employee_id, day)) != current.get((employee_id, day)):
            changed[employee_id].append(
                f"{day}: {previous.get((employee_id, day), 'none')} -> {current.get((employee_id, day), 'none')}"
            )
    return changed


def _notice(role: str, recipient: str | None, event_type: str, title: str, body: str, link: str | None = "/notifications") -> dict[str, object]:
    return {
        "user_role": role,
        "recipient_employee_id": recipient,
        "type": event_type,
        "title": title,
        "body": body,
        "link": link,
    }


def published_change_notices(before: object, after: object, employees: object, pods: object) -> list[dict[str, object]]:
    """Notify only employees whose cells changed, plus their pod leads."""
    changes = _changes(_as_entries(before), _as_entries(after))
    people = _people(employees)
    leads = _leads(pods)
    notices: list[dict[str, object]] = []
    seen: set[str] = set()
    for employee_id, lines in changes.items():
        if employee_id not in seen:
            seen.add(employee_id)
            notices.append(_notice(
                "EMPLOYEE",
                employee_id,
                "PUBLISHED_ROSTER_CHANGED",
                "Your published roster changed",
                "Before/after: " + "; ".join(lines),
            ))
        pod_id = people.get(employee_id, ("", None))[1]
        lead_id = leads.get(pod_id or "")
        if lead_id and lead_id not in seen:
            seen.add(lead_id)
            pod_lines = [line for member, member_lines in changes.items() if people.get(member, ("", None))[1] == pod_id for line in member_lines]
            notices.append(_notice(
                "POD_LEAD",
                lead_id,
                "PUBLISHED_ROSTER_CHANGED",
                "A published roster in your pod changed",
                "Before/after: " + "; ".join(pod_lines),
            ))
    return notices


def notify(event: str, payload: dict[str, object]) -> list[dict[str, object]]:
    """Single notification service. Callers persist the returned rows."""
    if event == "published_changed":
        return published_change_notices(payload.get("before"), payload.get("after"), payload.get("employees"), payload.get("pods"))
    if event == "leave_requested":
        employee_name = str(payload.get("employee_name", "An employee"))
        lead_id = str(payload.get("pod_lead_id") or "") or None
        body = f"{employee_name} requested {payload.get('leave_type', 'leave')} from {payload.get('date_from')} to {payload.get('date_to')}."
        notices = [_notice("OPS_MANAGER", None, "LEAVE_REQUESTED", "Leave requested", body, "/setup")]
        if lead_id:
            notices.append(_notice("POD_LEAD", lead_id, "LEAVE_REQUESTED", "Leave requested in your pod", body, "/setup"))
        return notices
    if event == "leave_decided":
        employee_id = str(payload.get("employee_id") or "") or None
        lead_id = str(payload.get("pod_lead_id") or "") or None
        decision = str(payload.get("decision", "updated"))
        body = f"Leave from {payload.get('date_from')} to {payload.get('date_to')} was {decision}."
        notices = []
        if employee_id:
            notices.append(_notice("EMPLOYEE", employee_id, "LEAVE_DECIDED", f"Leave {decision}", body, "/setup"))
        if lead_id and lead_id != employee_id:
            notices.append(_notice("POD_LEAD", lead_id, "LEAVE_DECIDED", f"Leave {decision}", body, "/setup"))
        return notices
    if event == "roster_generated":
        errors = int(payload.get("error_count") or 0)
        body = f"{payload.get('month')} generation finished with {errors} hard error(s)."
        return [_notice("OPS_MANAGER", None, "ROSTER_GENERATED", "Roster generated", body, "/")]
    if event == "submitted_for_approval":
        leads = payload.get("pod_lead_ids") if isinstance(payload.get("pod_lead_ids"), list) else []
        body = f"{payload.get('month')} version {payload.get('version')} is waiting for pod review."
        return [_notice("POD_LEAD", str(lead), "ROSTER_SUBMITTED", "Roster submitted for approval", body, "/approvals") for lead in leads]
    if event == "pod_reviewed":
        decision = str(payload.get("decision", "reviewed"))
        body = f"{payload.get('pod_name', 'A pod')} {decision} version {payload.get('version')}. {payload.get('comment', '')}".strip()
        return [_notice("OPS_MANAGER", None, "POD_REVIEWED", f"Pod {decision}", body, "/approvals")]
    if event == "published":
        employees = _people(payload.get("employees"))
        leads = set(_leads(payload.get("pods")).values())
        month = str(payload.get("month", ""))
        notices = [
            _notice("EMPLOYEE", employee_id, "ROSTER_PUBLISHED", "Your roster was published", f"{name}'s {month} roster is now published.", "/")
            for employee_id, (name, _pod) in employees.items()
        ]
        notices.extend(
            _notice("POD_LEAD", lead_id, "ROSTER_PUBLISHED", "Pod roster published", f"{month} roster is published.", "/")
            for lead_id in leads if lead_id and lead_id not in employees
        )
        return notices
    if event == "coverage_gap":
        lead_id = str(payload.get("pod_lead_id") or "") or None
        body = str(payload.get("message") or "A change opened a coverage gap.")
        notices = [_notice("OPS_MANAGER", None, "COVERAGE_GAP", "New coverage gap", body, "/")]
        if lead_id:
            notices.append(_notice("POD_LEAD", lead_id, "COVERAGE_GAP", "Coverage gap in your pod", body, "/"))
        return notices
    if event == "weekly_off_swap":
        body = str(payload.get("message") or "A weekly-off swap was applied.")
        ids = [str(item) for item in payload.get("employee_ids", [])] if isinstance(payload.get("employee_ids"), list) else []
        return [_notice("EMPLOYEE", employee_id, "WEEKLY_OFF_SWAP", "Weekly-off swap applied", body, "/") for employee_id in ids]
    raise ValueError(f"Unknown notification event: {event}")
