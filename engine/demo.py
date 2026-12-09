from __future__ import annotations

from .types import Assignment, CoverageRule, Employee, EngineConfig, Holiday, Leave, Preference, Process

MONTH = "2027-01"
EMPLOYEE_NAMES = [
    "Aarav Mehta", "Anaya Rao", "Ishaan Shah", "Diya Nair", "Rohan Iyer", "Mira Kapoor", "Kabir Das", "Sara Menon",
    "Dev Patel", "Nisha Sen", "Arjun Bose", "Tara Kulkarni", "Neil Thomas", "Aditi Jain", "Veer Sethi", "Leela Roy",
    "Karan Pillai", "Ira Dutta", "Adil Khan", "Maya Reddy", "Riya Sharma", "Sahil Verma", "Kavya Joshi", "Rehan Ali",
    "Meera Ghosh", "Vikram Rao", "Ishita Paul", "Om Malhotra", "Zoya Fernandes", "Krish Bhat", "Sana Qureshi", "Ankit Rao",
    "Pooja Nambiar", "Rahul Arora",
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
    def add_process(process_id: str, brand_id: str, name: str, calendar: str, owners: list[str], minimum: int = 1) -> None:
        processes.append(Process(process_id, brand_id, name, calendar))  # type: ignore[arg-type]
        rules.append(CoverageRule(process_id, minimum))
        allocation = 50 if len(owners) == 1 else 100 // len(owners)
        assignments.extend(Assignment(owner, process_id, "PRIMARY", allocation) for owner in owners)

    for index in range(20):
        brand_id, owner = brands[index]["id"], f"e{index + 1:02d}"
        cs_calendar = "ALL_365" if index == 0 else "DAILY_EXCEPT_HOLIDAYS" if index % 3 == 1 else "SUNDAYS_AND_HOLIDAYS_OFF"
        ret_calendar = "SUNDAYS_AND_HOLIDAYS_OFF" if index % 2 == 0 else "DAILY_EXCEPT_HOLIDAYS"
        cs, retention = f"p{index + 1:02d}-cs", f"p{index + 1:02d}-ret"
        add_process(cs, brand_id, "Customer Support", cs_calendar, [owner])
        add_process(retention, brand_id, "Retention", ret_calendar, [owner])
        assignments.append(Assignment(f"e{31 + index % 4:02d}", cs, "BACKUP", 2))
        assignments.append(Assignment(f"e{31 + (index + 2) % 4:02d}", cs, "BACKUP", 2))
        assignments.append(Assignment(f"e{31 + (index + 1) % 4:02d}", retention, "BACKUP", 2))
        assignments.append(Assignment(f"e{31 + (index + 3) % 4:02d}", retention, "BACKUP", 2))

    multi = [
        (20, "Customer Support", ["e21", "e22", "e23"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (20, "Retention", ["e21", "e22", "e23"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (21, "Customer Support", ["e24", "e25", "e26"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (21, "NDR", ["e24", "e25", "e26"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (22, "Customer Support", ["e27"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (22, "Abandoned Cart", ["e28"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (23, "Customer Support", ["e29"], "DAILY_EXCEPT_HOLIDAYS", 1),
        (23, "Retention", ["e30"], "SUNDAYS_AND_HOLIDAYS_OFF", 1),
        (24, "Customer Support", ["e21", "e22", "e23"], "SUNDAYS_AND_HOLIDAYS_OFF", 2),
    ]
    for brand_index, name, owners, calendar, minimum in multi:
        process_id = f"p{brand_index + 1:02d}-{name.lower().replace(' ', '-')}"
        add_process(process_id, brands[brand_index]["id"], name, calendar, owners, minimum)
        if name == "NDR":
            rules.append(CoverageRule(process_id, 2, weekday=0, priority=1))
        if brand_index == 24:
            rules.append(CoverageRule(process_id, 3, date_from="2027-01-20", date_to="2027-01-26", priority=2))
        if len(owners) == 1:
            floater = f"e{31 + brand_index % 4:02d}"
            assignments.append(Assignment(floater, process_id, "BACKUP", 2))
            second_floater = f"e{31 + (brand_index + 2) % 4:02d}"
            assignments.append(Assignment(second_floater, process_id, "BACKUP", 2))
    for assignment in assignments:
        if assignment.process_id.startswith(("p21-", "p22-", "p25-")):
            index = assignments.index(assignment)
            assignments[index] = Assignment(assignment.employee_id, assignment.process_id, assignment.role, 20)

    holidays = [Holiday("2027-01-26", "Republic Day"), Holiday("2027-01-08", "Aurum brand day", "BRAND", "b21"), Holiday("2027-01-15", "Orbit launch day", "BRAND", "b22")]
    leave_rows = [("e04", "2027-01-03"), ("e07", "2027-01-10"), ("e11", "2027-01-17"), ("e14", "2027-01-24"), ("e17", "2027-01-31"), ("e21", "2027-01-03"), ("e24", "2027-01-10"), ("e28", "2027-01-17")]
    leaves = [Leave(employee_id, day, day, "PLANNED", "APPROVED") for employee_id, day in leave_rows]
    leaves += [Leave("e06", "2027-01-10", "2027-01-10", "COMPOFF", "APPROVED"), Leave("e12", "2027-01-17", "2027-01-17", "COMPOFF", "APPROVED"), Leave("e10", "2027-01-25", "2027-01-27", "PLANNED", "PENDING")]
    preferences = [Preference(employee.id, [0 if index % 2 == 0 else 6], [1 if index % 2 == 0 else 5]) for index, employee in enumerate(employees[:10])]
    return EngineConfig(MONTH, employees, processes, assignments, rules, holidays, leaves, preferences), brands, pods
