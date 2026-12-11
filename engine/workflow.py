from __future__ import annotations

from collections import defaultdict
from urllib.parse import urlencode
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


def _change_rows(before: list[RosterEntry], after: list[RosterEntry]) -> dict[str, list[dict[str, str]]]:
    previous = {(entry.employee_id, entry.date): entry.status for entry in before}
    current = {(entry.employee_id, entry.date): entry.status for entry in after}
    changed: dict[str, list[dict[str, str]]] = defaultdict(list)
    for employee_id, day in sorted(set(previous) | set(current)):
        if previous.get((employee_id, day)) != current.get((employee_id, day)):
            changed[employee_id].append({
                "date": day,
                "before": previous.get((employee_id, day), "none"),
                "after": current.get((employee_id, day), "none"),
            })
    return changed


def _changes(before: list[RosterEntry], after: list[RosterEntry]) -> dict[str, list[str]]:
    return {
        employee_id: [f"{row['date']}: {row['before']} -> {row['after']}" for row in rows]
        for employee_id, rows in _change_rows(before, after).items()
    }


def _cell_link(employee_id: str, day: str) -> str:
    return "/?" + urlencode({"employeeId": employee_id, "date": day})


def _issue_link(issue: object, employee_id: str | None = None) -> str:
    if isinstance(issue, dict):
        code = issue.get("code")
        day = issue.get("date")
        process_id = issue.get("process_id", issue.get("processId"))
    else:
        code = getattr(issue, "code", None)
        day = getattr(issue, "date", None)
        process_id = getattr(issue, "process_id", None)
    if day and code:
        return "/?" + urlencode({"issueCode": code, "processId": process_id or "", "date": day, "employeeId": employee_id or ""})
    return _cell_link(employee_id, str(day)) if employee_id and day else "/"


def _field(value: object, key: str, default: object = None) -> object:
    if isinstance(value, dict):
        return value.get(key, default)
    return getattr(value, key, default)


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
    changes = _change_rows(_as_entries(before), _as_entries(after))
    people = _people(employees)
    leads = _leads(pods)
    notices: list[dict[str, object]] = []
    seen: set[tuple[str, str]] = set()
    for employee_id, rows in changes.items():
        lines = [f"{row['date']}: {row['before']} -> {row['after']}" for row in rows]
        recipient = ("EMPLOYEE", employee_id)
        if recipient not in seen:
            seen.add(recipient)
            notices.append(_notice(
                "EMPLOYEE", employee_id, "PUBLISHED_ROSTER_CHANGED", "Your published roster changed",
                "Before/after: " + "; ".join(lines), _cell_link(employee_id, rows[0]["date"]),
            ))
        pod_id = people.get(employee_id, ("", None))[1]
        lead_id = leads.get(pod_id or "")
        lead_key = ("POD_LEAD", lead_id or "")
        if lead_id and lead_key not in seen:
            seen.add(lead_key)
            pod_rows = [row for member, member_rows in changes.items() if people.get(member, ("", None))[1] == pod_id for row in member_rows]
            pod_lines = [f"{row['date']}: {row['before']} -> {row['after']}" for row in pod_rows]
            target_member = next(member for member, member_rows in changes.items() if people.get(member, ("", None))[1] == pod_id and member_rows)
            notices.append(_notice(
                "POD_LEAD",
                lead_id,
                "PUBLISHED_ROSTER_CHANGED",
                "A published roster in your pod changed",
                "Before/after: " + "; ".join(pod_lines),
                _cell_link(target_member, next(row["date"] for row in changes[target_member])),
            ))
    return notices


def resolution_applied_notices(payload: dict[str, object]) -> list[dict[str, object]]:
    """Notify only the people involved in an applied absence/coverage resolution."""
    candidate = payload.get("candidate")
    issue = payload.get("issue")
    covering_id = str(payload.get("covering_employee_id") or _field(candidate, "employee_id", ""))
    absent_raw = payload.get("absent_employee_id") or _field(issue, "employee_id")
    absent_id = str(absent_raw) if absent_raw else ""
    day = str(_field(issue, "date", payload.get("date", "")))
    process_id = str(_field(issue, "process_id", payload.get("process_id", "")) or "")
    issue_code = str(_field(issue, "code", "COVERAGE_RESOLUTION"))
    cost = bool(payload.get("costs_comp_off", _field(candidate, "costs_comp_off", False)))
    people = _people(payload.get("employees"))
    pods = payload.get("pods")
    leads = _leads(pods)
    changes = _change_rows(_as_entries(payload.get("before")), _as_entries(payload.get("after")))
    coverer_name = people.get(covering_id, (covering_id, None))[0]
    absent_name = people.get(absent_id, (absent_id, None))[0] if absent_id else "the absent employee"
    process_label = process_id or "the affected process"
    cost_text = "Cost: 1 comp-off." if cost else "Cost: no comp-off."
    change_lines = [f"{row['date']}: {row['before']} -> {row['after']}" for row in changes.get(covering_id, [])]
    coverer_body = f"Coverage resolution for {process_label} on {day}. "
    coverer_body += "Before/after: " + ("; ".join(change_lines) if change_lines else f"cell state retained as scheduled for {day}.")
    coverer_body += f" {cost_text}"
    notices: list[dict[str, object]] = []
    recipients: set[tuple[str, str | None]] = set()

    def append(role: str, recipient: str | None, title: str, body: str, link: str) -> None:
        key = (role, recipient)
        if key in recipients:
            return
        recipients.add(key)
        notices.append(_notice(role, recipient, "COVERAGE_RESOLUTION_APPLIED", title, body, link))

    if covering_id:
        target_day = changes.get(covering_id, [{}])[0].get("date", day)
        append("EMPLOYEE", covering_id, "Coverage assigned to you", coverer_body, _cell_link(covering_id, target_day))
    if absent_id and absent_id != covering_id:
        append(
            "EMPLOYEE", absent_id, "Coverage arranged for your absence",
            f"{coverer_name} was selected for {process_label} on {day}. {cost_text}",
            _issue_link(issue, absent_id),
        )

    affected_pods = {
        people[employee_id][1] for employee_id in (absent_id, covering_id)
        if employee_id in people and people[employee_id][1]
    }
    for pod_id in sorted(affected_pods):
        lead_id = leads.get(str(pod_id))
        if not lead_id:
            continue
        member_id = absent_id if absent_id in people and people[absent_id][1] == pod_id else covering_id
        append(
            "POD_LEAD", lead_id, "Coverage resolution in your pod",
            f"{coverer_name} covers {process_label} on {day} after {absent_name}'s absence. {cost_text}",
            _issue_link(issue, member_id),
        )
    append(
        "OPS_MANAGER", None, "Coverage resolution applied",
        f"{coverer_name} was assigned to {process_label} on {day}; absent employee: {absent_name}. {cost_text}",
        _issue_link(issue, absent_id or covering_id),
    )
    return notices


def notify(event: str, payload: dict[str, object]) -> list[dict[str, object]]:
    """Single notification service. Callers persist the returned rows."""
    if event == "published_changed":
        return published_change_notices(payload.get("before"), payload.get("after"), payload.get("employees"), payload.get("pods"))
    if event == "resolution_applied":
        return resolution_applied_notices(payload)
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
        issue = payload.get("issue")
        employee_id = str(payload.get("employee_id") or "") or None
        link = _issue_link(issue, employee_id) if issue else _cell_link(employee_id, str(payload.get("date"))) if employee_id and payload.get("date") else "/"
        notices = [_notice("OPS_MANAGER", None, "COVERAGE_GAP", "New coverage gap", body, link)]
        if lead_id:
            notices.append(_notice("POD_LEAD", lead_id, "COVERAGE_GAP", "Coverage gap in your pod", body, link))
        return notices
    if event == "weekly_off_swap":
        body = str(payload.get("message") or "A weekly-off swap was applied.")
        ids = [str(item) for item in payload.get("employee_ids", [])] if isinstance(payload.get("employee_ids"), list) else []
        return [_notice("EMPLOYEE", employee_id, "WEEKLY_OFF_SWAP", "Weekly-off swap applied", body, "/") for employee_id in ids]
    raise ValueError(f"Unknown notification event: {event}")
