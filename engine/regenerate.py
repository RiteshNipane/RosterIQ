from __future__ import annotations

from dataclasses import asdict
from datetime import date, timedelta
from .generate import calculate_metrics, generate_roster
from .types import EngineConfig, RosterEntry
from .validate import validate


def regenerate(roster: list[RosterEntry], config: EngineConfig, *, employee_ids: list[str] | None = None,
               dates: list[str] | None = None, history_entries: list[RosterEntry] | None = None) -> dict[str, object]:
    proposed = generate_roster(config, history_entries=history_entries)["entries"]
    assert isinstance(proposed, list)
    current = {(entry.employee_id, entry.date): entry for entry in roster}
    generated = {(entry.employee_id, entry.date): entry for entry in proposed}
    employee_filter = set(employee_ids) if employee_ids is not None else None
    week_filter = None
    if dates is not None:
        week_filter = {(date.fromisoformat(day) - timedelta(days=date.fromisoformat(day).weekday())).isoformat() for day in dates}
    def in_scope(entry: RosterEntry) -> bool:
        monday = (date.fromisoformat(entry.date) - timedelta(days=date.fromisoformat(entry.date).weekday())).isoformat()
        return (employee_filter is None or entry.employee_id in employee_filter) and (week_filter is None or monday in week_filter)
    result: dict[tuple[str, str], RosterEntry] = {}
    all_keys = set(current) | set(generated)
    for key in all_keys:
        before, after = current.get(key), generated.get(key)
        anchor = before or after
        if anchor is None:
            continue
        selected = before if before and (before.locked or before.source == "MANUAL" or not in_scope(before)) else after
        if selected:
            result[key] = selected
    entries = sorted(result.values(), key=lambda entry: (entry.date, entry.employee_id))
    added, changed, removed = [], [], []
    for key in all_keys:
        before, after = current.get(key), result.get(key)
        if before is None and after:
            added.append({"employee_id": after.employee_id, "date": after.date, "after": asdict(after)})
        elif before and after is None:
            removed.append({"employee_id": before.employee_id, "date": before.date, "before": asdict(before)})
        elif before and after and before != after:
            changed.append({"employee_id": after.employee_id, "date": after.date, "before": asdict(before), "after": asdict(after)})
    before_errors = sum(issue.severity == "ERROR" for issue in validate(roster, config, history_entries=history_entries))
    after_errors = sum(issue.severity == "ERROR" for issue in validate(entries, config, history_entries=history_entries))
    return {"entries": entries, "added": added, "changed": changed, "removed": removed,
            "before_issue_count": before_errors, "after_issue_count": after_errors,
            "metrics": calculate_metrics(entries, config, history_entries=history_entries)}
