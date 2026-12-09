from __future__ import annotations

from datetime import date
from .types import CoverageRule, Holiday, Process


def is_holiday_for_process(process: Process, day: str, holidays: list[Holiday]) -> bool:
    return any(item.date == day and (item.scope == "GLOBAL" or item.brand_id == process.brand_id) for item in holidays)


def is_required(process: Process, day: str, holidays: list[Holiday]) -> bool:
    if not process.active:
        return False
    if process.calendar_type == "ALL_365":
        return True
    holiday = is_holiday_for_process(process, day, holidays)
    if process.calendar_type == "DAILY_EXCEPT_HOLIDAYS":
        return not holiday
    return date.fromisoformat(day).weekday() != 6 and not holiday


def _range_width(rule: CoverageRule) -> int:
    if not rule.date_from or not rule.date_to:
        return 10**12
    return (date.fromisoformat(rule.date_to) - date.fromisoformat(rule.date_from)).days


def required_staff(process: Process, day: str, holidays: list[Holiday], rules: list[CoverageRule]) -> int:
    if not is_required(process, day, holidays):
        return 0
    relevant = [rule for rule in rules if rule.process_id == process.id]
    date_rules = [rule for rule in relevant if (rule.date_from or rule.date_to)
                  and (not rule.date_from or rule.date_from <= day)
                  and (not rule.date_to or rule.date_to >= day)]
    if date_rules:
        selected = min(date_rules, key=lambda rule: (_range_width(rule), -rule.priority))
        return max(0, selected.min_staff)
    weekday = date.fromisoformat(day).weekday()
    weekday_rules = [rule for rule in relevant if rule.weekday == weekday]
    if weekday_rules:
        return max(0, max(weekday_rules, key=lambda rule: rule.priority).min_staff)
    defaults = [rule for rule in relevant if rule.weekday is None and not rule.date_from and not rule.date_to]
    return max(0, max(defaults, key=lambda rule: rule.priority).min_staff) if defaults else 1
