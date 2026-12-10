from __future__ import annotations

from .types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Leave, Preference, Process

MONTH = "2027-01"
# Sundays on this brand are already covered by the designated backup. The scripted
# The seeded change-demo uses a date where a trained backup can cover without creating
# a second hard error when their weekly off is swapped.
DEMO_GAP = {
    "employee_id": "e01",
    "employee_name": "Aarav Mehta",
    "brand_id": "b01",
    "brand_name": "Aster Home",
    "process_id": "p01-cs",
    "process_name": "Customer Support",
    "date": "2027-01-07",
    "note": "Required ALL_365 day where Aarav Mehta is the only working assignee. Applying leave here opens a coverage gap that a trained backup can resolve without creating another hard error.",
}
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


def create_demo_data() -> tuple[EngineConfig, list[dict[str, str]], list[dict[str, str]]]:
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
    rules.append(CoverageRule("p25-cs", 3, date_from="2027-01-20", date_to="2027-01-26", priority=2))

    holidays = [
        Holiday("2027-01-26", "Republic Day"),
        Holiday("2027-01-08", "Aurum brand day", "BRAND", "b21"),
        Holiday("2027-01-15", "Orbit launch day", "BRAND", "b22"),
    ]
    leave_rows = [
        ("e04", "2027-01-03"),
        ("e07", "2027-01-29"),
        ("e11", "2027-01-17"),
        ("e14", "2027-01-24"),
        ("e17", "2027-01-31"),
        ("e21", "2027-01-05"),
        ("e24", "2027-01-12"),
        ("e28", "2027-01-19"),
    ]
    leaves = [Leave(employee_id, day, day, "PLANNED", "APPROVED") for employee_id, day in leave_rows]
    leaves += [
        Leave("e06", "2027-01-10", "2027-01-10", "COMPOFF", "APPROVED"),
        Leave("e12", "2027-01-17", "2027-01-17", "COMPOFF", "APPROVED"),
        Leave("e10", "2027-01-25", "2027-01-27", "PLANNED", "PENDING"),
    ]
    # Each employee gets one weekly day off. Keep demo preferences feasible by
    # expressing a preferred off day without an additional conflicting avoid day.
    preferences = [Preference(employee.id, [0 if index % 2 == 0 else 6], []) for index, employee in enumerate(employees[:10])]
    return EngineConfig(MONTH, employees, processes, assignments, rules, holidays, leaves, preferences), brands, pods
