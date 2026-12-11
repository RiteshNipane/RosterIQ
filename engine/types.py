from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Literal, Mapping, TypeAlias

CalendarType: TypeAlias = Literal["ALL_365", "DAILY_EXCEPT_HOLIDAYS", "SUNDAYS_AND_HOLIDAYS_OFF"]
EntryStatus: TypeAlias = Literal["WORK", "WEEKLY_OFF", "HOLIDAY", "LEAVE", "COMPOFF"]
IssueSeverity: TypeAlias = Literal["ERROR", "WARNING"]
IssueCode: TypeAlias = Literal[
    "NO_COVERAGE", "UNDER_MIN_STAFF", "LEAVE_BREAKS_COVERAGE", "DOUBLE_BOOKED",
    "ENTRY_CONFLICT", "MAX_CONSECUTIVE_EXCEEDED", "WEEKLY_OFF_MISSING",
    "PREFERENCE_VIOLATED", "UNFAIR_DISTRIBUTION", "SINGLE_POINT_OF_FAILURE",
    "LOW_SLACK", "COMPOFF_OWED", "BACKUP_OVERCOMMITTED", "OVER_ALLOCATION", "WEEKLY_OFF_EXCEEDED",
]


@dataclass(frozen=True)
class Employee:
    id: str
    name: str
    pod_id: str | None = None
    active: bool = True
    max_consecutive_days: int = 6
    weekly_offs_per_week: int = 1


@dataclass(frozen=True)
class Process:
    id: str
    brand_id: str
    name: str
    calendar_type: CalendarType = "ALL_365"
    active: bool = True


@dataclass(frozen=True)
class Assignment:
    employee_id: str
    process_id: str
    role: Literal["PRIMARY", "BACKUP"] = "PRIMARY"
    allocation_pct: int = 100


@dataclass(frozen=True)
class CoverageRule:
    process_id: str
    min_staff: int
    weekday: int | None = None
    date_from: str | None = None
    date_to: str | None = None
    priority: int = 0


@dataclass(frozen=True)
class Holiday:
    date: str
    name: str
    scope: Literal["GLOBAL", "BRAND"] = "GLOBAL"
    brand_id: str | None = None


@dataclass(frozen=True)
class Leave:
    employee_id: str
    date_from: str
    date_to: str
    type: Literal["PLANNED", "COMPOFF", "SICK"]
    status: Literal["PENDING", "APPROVED", "REJECTED"]


@dataclass(frozen=True)
class Preference:
    employee_id: str
    preferred_off_weekdays: list[int] = field(default_factory=list)
    avoid_weekdays: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class RosterEntry:
    employee_id: str
    date: str
    status: EntryStatus
    locked: bool = False
    source: Literal["GENERATED", "MANUAL", "RESOLUTION"] = "GENERATED"


@dataclass(frozen=True)
class EngineConfig:
    month: str
    employees: list[Employee]
    processes: list[Process]
    assignments: list[Assignment]
    coverage_rules: list[CoverageRule] = field(default_factory=list)
    holidays: list[Holiday] = field(default_factory=list)
    leaves: list[Leave] = field(default_factory=list)
    preferences: list[Preference] = field(default_factory=list)


@dataclass
class Issue:
    code: IssueCode
    severity: IssueSeverity
    date: str
    message: str
    why: str
    suggestions: list[str] = field(default_factory=list)
    employee_id: str | None = None
    brand_id: str | None = None
    process_id: str | None = None


@dataclass(frozen=True)
class PreferenceOutcome:
    employee_id: str
    employee_name: str
    week_start: str
    preferred_weekdays: list[int]
    preferred_dates: list[str]
    opportunity: bool
    honored: bool
    reason: str


@dataclass
class Metrics:
    coverage_pct: int
    error_count: int
    warning_count: int
    fairness_score: int
    preference_satisfaction_pct: int
    weekly_off_counts: dict[str, int]
    sunday_duty_counts: dict[str, int]
    holiday_duty_counts: dict[str, int]
    comp_offs_owed: int = 0
    preferred_offs_honored: int = 0
    preference_opportunities: int = 0
    preference_outcomes: list[PreferenceOutcome] = field(default_factory=list)
    sunday_holiday_duty_counts: dict[str, int] = field(default_factory=dict)
    fairness_eligible_employee_ids: list[str] = field(default_factory=list)


def _get(row: Mapping[str, object], snake: str, camel: str | None = None, default: object = None) -> object:
    return row.get(snake, row.get(camel or snake, default))


def config_from_dict(data: Mapping[str, object]) -> EngineConfig:
    employees = [Employee(
        id=str(row["id"]), name=str(row.get("name", row["id"])),
        pod_id=(str(_get(row, "pod_id", "podId")) if _get(row, "pod_id", "podId") is not None else None),
        active=bool(row.get("active", True)),
        max_consecutive_days=int(_get(row, "max_consecutive_days", "maxConsecutiveDays", 6)),
        weekly_offs_per_week=int(_get(row, "weekly_offs_per_week", "weeklyOffsPerWeek", 1)),
    ) for row in data.get("employees", [])]  # type: ignore[union-attr]
    processes = [Process(
        id=str(row["id"]), brand_id=str(_get(row, "brand_id", "brandId")), name=str(row["name"]),
        calendar_type=str(_get(row, "calendar_type", "calendarType", "ALL_365")), active=bool(row.get("active", True)),
    ) for row in data.get("processes", [])]  # type: ignore[union-attr]
    assignments = [Assignment(
        employee_id=str(_get(row, "employee_id", "employeeId")), process_id=str(_get(row, "process_id", "processId")),
        role=str(row.get("role", "PRIMARY")), allocation_pct=int(_get(row, "allocation_pct", "allocationPct", 100)),
    ) for row in data.get("assignments", [])]  # type: ignore[union-attr]
    rules = [CoverageRule(
        process_id=str(_get(row, "process_id", "processId")), min_staff=int(_get(row, "min_staff", "minStaff", 1)),
        weekday=(int(row["weekday"]) if row.get("weekday") is not None else None),
        date_from=(str(_get(row, "date_from", "dateFrom")) if _get(row, "date_from", "dateFrom") is not None else None),
        date_to=(str(_get(row, "date_to", "dateTo")) if _get(row, "date_to", "dateTo") is not None else None),
        priority=int(row.get("priority", 0)),
    ) for row in data.get("coverage_rules", data.get("coverageRules", []))]  # type: ignore[union-attr]
    holidays = [Holiday(
        date=str(row["date"]), name=str(row["name"]), scope=str(row.get("scope", "GLOBAL")),
        brand_id=(str(_get(row, "brand_id", "brandId")) if _get(row, "brand_id", "brandId") is not None else None),
    ) for row in data.get("holidays", [])]  # type: ignore[union-attr]
    leaves = [Leave(
        employee_id=str(_get(row, "employee_id", "employeeId")), date_from=str(_get(row, "date_from", "dateFrom")),
        date_to=str(_get(row, "date_to", "dateTo")), type=str(row["type"]), status=str(row["status"]),
    ) for row in data.get("leaves", [])]  # type: ignore[union-attr]
    preferences = [Preference(
        employee_id=str(_get(row, "employee_id", "employeeId")),
        preferred_off_weekdays=list(_get(row, "preferred_off_weekdays", "preferredOffWeekdays", [])),
        avoid_weekdays=list(_get(row, "avoid_weekdays", "avoidWeekdays", _get(row, "avoidDays", []))),
    ) for row in data.get("preferences", [])]  # type: ignore[union-attr]
    return EngineConfig(
        month=str(data.get("month", "")), employees=employees, processes=processes, assignments=assignments,
        coverage_rules=rules, holidays=holidays, leaves=leaves, preferences=preferences,
    )


def entry_from_dict(row: Mapping[str, object]) -> RosterEntry:
    return RosterEntry(
        employee_id=str(_get(row, "employee_id", "employeeId")), date=str(row["date"]), status=str(row["status"]),
        locked=bool(row.get("locked", False)), source=str(row.get("source", "GENERATED")),
    )


def issue_to_dict(issue: Issue) -> dict[str, object]:
    return asdict(issue)
