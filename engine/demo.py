from __future__ import annotations

from .types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Leave, Preference, Process
from .demo_range import DEMO_RANGE, has_seeded_constraints

MONTH = DEMO_RANGE["default"]
EMPLOYEE_NAMES = [
    "Aarav Mehta", "Anaya Rao", "Ishaan Shah", "Diya Nair", "Rohan Iyer", "Mira Kapoor", "Kabir Das", "Sara Menon",
    "Dev Patel", "Nisha Sen", "Arjun Bose", "Tara Kulkarni", "Neil Thomas", "Aditi Jain", "Veer Sethi", "Leela Roy",
    "Karan Pillai", "Ira Dutta", "Adil Khan", "Maya Reddy", "Riya Sharma", "Sahil Verma", "Kavya Joshi", "Rehan Ali",
    "Meera Ghosh", "Vikram Rao", "Ishita Paul", "Om Malhotra", "Zoya Fernandes", "Krish Bhat", "Sana Qureshi", "Ankit Rao",
    "Pooja Nambiar", "Rahul Arora", "Nitin Desai", "Priya Kulkarni", "Aman Sethi", "Rhea Kapoor",
]
BRAND_NAMES = [
    "Aster Home", "Mellow Skin", "Nadi Naturals", "Copper Kettle", "Northstar Kids", "Mitti Studio", "Goodday Pantry", "Serein Living",
    "Thread Theory", "Pine & Palm", "Kora Wellness", "Bluebird Baby", "Sunday Supply", "Lumen House", "Kindred Coffee", "Saffron Lane",
    "Fieldnote", "Tula Organics", "Paper Kite", "Monsoon Market", "Aurum Beauty", "Orbit Outdoors", "Juniper Foods", "Studio Kasa", "True North Gear",
]


def create_demo_data(month: str = MONTH) -> tuple[EngineConfig, list[dict[str, str]], list[dict[str, str]]]:
    employees = [Employee(f"e{index + 1:02d}", name, f"pod{min(4, index // 9 + 1)}") for index, name in enumerate(EMPLOYEE_NAMES)]
    brands = [{"id": f"b{index + 1:02d}", "name": name} for index, name in enumerate(BRAND_NAMES)]
    pods = [
        {"id": "pod1", "name": "Evergreen", "lead_employee_id": "e01"},
        {"id": "pod2", "name": "Tidepool", "lead_employee_id": "e10"},
        {"id": "pod3", "name": "Canopy", "lead_employee_id": "e19"},
        {"id": "pod4", "name": "Orbit", "lead_employee_id": "e28"},
    ]
    processes: list[Process] = []
    assignments: list[Assignment] = []
    rules: list[CoverageRule] = []

    def add_process(process_id: str, brand_id: str, name: str, calendar: str, owners: list[str], minimum: int = 1, allocation: int | None = None) -> None:
        processes.append(Process(process_id, brand_id, name, calendar))  # type: ignore[arg-type]
        rules.append(CoverageRule(process_id, minimum))
        pct = allocation if allocation is not None else (50 if len(owners) == 1 else 100 // len(owners))
        assignments.extend(Assignment(owner, process_id, "PRIMARY", pct) for owner in owners)

    # 20 single-owner brands (80% of 25 brands)
    for index in range(20):
        brand_id, owner = brands[index]["id"], f"e{index + 1:02d}"
        cs_calendar = "ALL_365" if index == 0 else "DAILY_EXCEPT_HOLIDAYS" if index % 3 == 1 else "SUNDAYS_AND_HOLIDAYS_OFF"
        ret_calendar = "SUNDAYS_AND_HOLIDAYS_OFF" if index % 2 == 0 else "DAILY_EXCEPT_HOLIDAYS"
        cs, retention = f"p{index + 1:02d}-cs", f"p{index + 1:02d}-ret"
        add_process(cs, brand_id, "Customer Support", cs_calendar, [owner])
        add_process(retention, brand_id, "Retention", ret_calendar, [owner])
        backup_base = index * 2 % 8
        assignments.append(Assignment(f"e{31 + backup_base:02d}", cs, "BACKUP", 2))
        if index != 0:
            assignments.append(Assignment(f"e{31 + (backup_base + 1) % 8:02d}", cs, "BACKUP", 2))
        if index == 16:
            assignments.append(Assignment("e38", cs, "BACKUP", 2))
        assignments.append(Assignment(f"e{31 + (backup_base + 2) % 8:02d}", retention, "BACKUP", 2))
        assignments.append(Assignment(f"e{31 + (backup_base + 3) % 8:02d}", retention, "BACKUP", 2))

    # 2 brands with 3 employees on separate processes (b21 Aurum Beauty, b22 Orbit Outdoors)
    # b21: e21 (CS), e22 (Retention), e23 (NDR) + cross-process backups
    add_process("p21-cs", "b21", "Customer Support", "SUNDAYS_AND_HOLIDAYS_OFF", ["e21"], 1, 40)
    assignments.append(Assignment("e22", "p21-cs", "BACKUP", 15))
    add_process("p21-ret", "b21", "Retention", "SUNDAYS_AND_HOLIDAYS_OFF", ["e22"], 1, 40)
    assignments.append(Assignment("e23", "p21-ret", "BACKUP", 20))
    add_process("p21-ndr", "b21", "NDR", "SUNDAYS_AND_HOLIDAYS_OFF", ["e23"], 1, 40)
    assignments.extend([Assignment("e21", "p21-ndr", "BACKUP", 20), Assignment("e22", "p21-ndr", "BACKUP", 15)])
    rules.append(CoverageRule("p21-ndr", 2, weekday=0, priority=1))

    # b22: e24 (CS), e25 (Retention), e26 (NDR) + cross-process backups
    add_process("p22-cs", "b22", "Customer Support", "SUNDAYS_AND_HOLIDAYS_OFF", ["e24"], 1, 50)
    assignments.append(Assignment("e25", "p22-cs", "BACKUP", 25))
    add_process("p22-ret", "b22", "Retention", "SUNDAYS_AND_HOLIDAYS_OFF", ["e25"], 1, 50)
    assignments.append(Assignment("e26", "p22-ret", "BACKUP", 25))
    add_process("p22-ndr", "b22", "NDR", "SUNDAYS_AND_HOLIDAYS_OFF", ["e26"], 1, 50)
    assignments.extend([Assignment("e24", "p22-ndr", "BACKUP", 25), Assignment("e25", "p22-ndr", "BACKUP", 25)])
    rules.append(CoverageRule("p22-ndr", 2, weekday=0, priority=1))

    # 2 brands with 2 employees (b23 Juniper Foods, b24 Studio Kasa)
    add_process("p23-cs", "b23", "Customer Support", "SUNDAYS_AND_HOLIDAYS_OFF", ["e27"], 1, 80)
    assignments.extend([Assignment("e35", "p23-cs", "BACKUP", 10), Assignment("e36", "p23-cs", "BACKUP", 10)])
    add_process("p23-abandoned-cart", "b23", "Abandoned Cart", "SUNDAYS_AND_HOLIDAYS_OFF", ["e28"], 1, 80)
    assignments.extend([Assignment("e35", "p23-abandoned-cart", "BACKUP", 10), Assignment("e36", "p23-abandoned-cart", "BACKUP", 10)])

    add_process("p24-cs", "b24", "Customer Support", "DAILY_EXCEPT_HOLIDAYS", ["e29"], 1, 80)
    assignments.extend([Assignment("e37", "p24-cs", "BACKUP", 10), Assignment("e38", "p24-cs", "BACKUP", 10)])
    add_process("p24-ret", "b24", "Retention", "SUNDAYS_AND_HOLIDAYS_OFF", ["e30"], 1, 80)
    assignments.extend([Assignment("e37", "p24-ret", "BACKUP", 10), Assignment("e38", "p24-ret", "BACKUP", 10)])

    # 1 brand with overlapping processes on a shared process needing min 2 + sale week override (b25 True North Gear)
    add_process("p25-cs", "b25", "Customer Support", "SUNDAYS_AND_HOLIDAYS_OFF", ["e21", "e22", "e23"], 2, 30)
    if has_seeded_constraints(month):
        sale_start = 20
        sale_end = 26
        year, month_number = (int(part) for part in month.split("-"))
        from calendar import monthrange
        sale_end = min(sale_end, monthrange(year, month_number)[1])
        rules.append(CoverageRule("p25-cs", 3, date_from=f"{month}-{sale_start:02d}", date_to=f"{month}-{sale_end:02d}", priority=2))

    month_fixtures: dict[str, tuple[list[tuple[int, str, str, str | None]], list[tuple[str, int, int, str, str]]]] = {
        "2027-01": (
            [(26, "Republic Day", "GLOBAL", None), (8, "Aurum brand day", "BRAND", "b21"), (15, "Orbit launch day", "BRAND", "b22")],
            [("e04", 3, 3, "PLANNED", "APPROVED"), ("e07", 29, 29, "PLANNED", "APPROVED"), ("e11", 17, 17, "PLANNED", "APPROVED"),
             ("e14", 24, 24, "PLANNED", "APPROVED"), ("e17", 31, 31, "PLANNED", "APPROVED"), ("e21", 5, 5, "PLANNED", "APPROVED"),
             ("e24", 12, 12, "PLANNED", "APPROVED"), ("e28", 19, 19, "PLANNED", "APPROVED"), ("e06", 10, 10, "COMPOFF", "APPROVED"),
             ("e12", 17, 17, "COMPOFF", "APPROVED"), ("e10", 25, 27, "PLANNED", "PENDING")]
        ),
        "2027-02": (
            [(19, "Seeded February holiday", "GLOBAL", None), (8, "Aurum brand day", "BRAND", "b21")],
            [("e04", 2, 2, "PLANNED", "APPROVED"), ("e07", 26, 26, "PLANNED", "APPROVED"), ("e11", 14, 14, "PLANNED", "APPROVED"),
             ("e14", 21, 21, "PLANNED", "APPROVED"), ("e17", 28, 28, "PLANNED", "APPROVED"), ("e21", 4, 4, "PLANNED", "APPROVED"),
             ("e24", 11, 11, "PLANNED", "APPROVED"), ("e28", 18, 18, "PLANNED", "APPROVED"), ("e06", 7, 7, "COMPOFF", "APPROVED"),
             ("e12", 14, 14, "COMPOFF", "APPROVED"), ("e10", 22, 24, "PLANNED", "PENDING")]
        ),
    }
    fixtures = month_fixtures.get(month) if has_seeded_constraints(month) else None
    year, month_number = (int(part) for part in month.split("-"))
    holidays = [Holiday(f"{year:04d}-{month_number:02d}-{day:02d}", name, scope, brand_id) for day, name, scope, brand_id in (fixtures[0] if fixtures else [])]
    leaves = [Leave(employee_id, f"{year:04d}-{month_number:02d}-{start:02d}", f"{year:04d}-{month_number:02d}-{end:02d}", leave_type, status)
              for employee_id, start, end, leave_type, status in (fixtures[1] if fixtures else [])]
    # Each employee gets one weekly day off. Keep demo preferences feasible by
    # expressing a preferred off day without an additional conflicting avoid day.
    preferences = [Preference(employee.id, [0 if index % 2 == 0 else 6], []) for index, employee in enumerate(employees[:10])]
    return EngineConfig(month, employees, processes, assignments, rules, holidays, leaves, preferences), brands, pods
