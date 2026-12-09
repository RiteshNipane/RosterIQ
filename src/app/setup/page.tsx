"use client";

import { useState } from "react";
import { useRoster } from "@/lib/roster-context";
import type { Leave } from "@/lib/types";

export default function SetupPage() {
  const roster = useRoster();
  const config = roster.config;
  const [brandName, setBrandName] = useState("");
  const [processBrand, setProcessBrand] = useState(roster.brands[0]?.id ?? "");
  const [processName, setProcessName] = useState("Customer Support");
  const [calendar, setCalendar] = useState<"ALL_365" | "DAILY_EXCEPT_HOLIDAYS" | "SUNDAYS_AND_HOLIDAYS_OFF">("DAILY_EXCEPT_HOLIDAYS");
  const [assignEmployee, setAssignEmployee] = useState("e31");
  const [assignProcess, setAssignProcess] = useState("p01-cs");
  const [assignRole, setAssignRole] = useState<"PRIMARY" | "BACKUP">("BACKUP");
  const [allocation, setAllocation] = useState(10);
  const [ruleProcess, setRuleProcess] = useState("p21-ndr");
  const [ruleMin, setRuleMin] = useState(2);
  const [ruleWeekday, setRuleWeekday] = useState("0");
  const [holidayDate, setHolidayDate] = useState("2027-01-20");
  const [holidayName, setHolidayName] = useState("Sale support day");
  const [holidayBrand, setHolidayBrand] = useState("");
  const [leaveEmployee, setLeaveEmployee] = useState(roster.employeeId);
  const [leaveFrom, setLeaveFrom] = useState("2027-01-18");
  const [leaveTo, setLeaveTo] = useState("2027-01-18");

  if (!config) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Team setup</h2>
          <p className="text-sm text-slate-500">Changes stay in this session and are sent to the Python engine. Regenerate after structural edits.</p>
        </div>
        {roster.role === "OPS_MANAGER" && <button className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white" onClick={() => void roster.regenerateSetup()}>Regenerate draft</button>}
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const id = `b${Date.now()}`; roster.updateConfig((current, brands) => ({ brands: [...brands, { id, name: brandName || "New brand" }], config: current }), `Added brand ${brandName || "New brand"}.`); setBrandName(""); }}>
          <h3 className="font-semibold">Add brand</h3>
          <input aria-label="Brand name" value={brandName} onChange={(event) => setBrandName(event.target.value)} placeholder="Brand name" className="mt-3 w-full rounded-lg border px-3 py-2" />
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add brand</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const id = `p${Date.now()}`; roster.updateConfig((current, brands) => ({ brands, config: { ...current, processes: [...current.processes, { id, brand_id: processBrand, name: processName, calendar_type: calendar, active: true }], coverage_rules: [...current.coverage_rules, { process_id: id, min_staff: 1, weekday: null, date_from: null, date_to: null, priority: 0 }] } }), `Added process ${processName}.`); }}>
          <h3 className="font-semibold">Add process</h3>
          <select aria-label="Process brand" value={processBrand} onChange={(event) => setProcessBrand(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{roster.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select>
          <input aria-label="Process name" value={processName} onChange={(event) => setProcessName(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2" />
          <select aria-label="Calendar type" value={calendar} onChange={(event) => setCalendar(event.target.value as typeof calendar)} className="mt-2 w-full rounded-lg border px-3 py-2"><option value="ALL_365">ALL_365</option><option value="DAILY_EXCEPT_HOLIDAYS">DAILY_EXCEPT_HOLIDAYS</option><option value="SUNDAYS_AND_HOLIDAYS_OFF">SUNDAYS_AND_HOLIDAYS_OFF</option></select>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add process</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, assignments: [...current.assignments, { employee_id: assignEmployee, process_id: assignProcess, role: assignRole, allocation_pct: allocation }] } }), `Assigned ${assignEmployee} to ${assignProcess}.`); }}>
          <h3 className="font-semibold">Add assignment</h3>
          <select aria-label="Assignment employee" value={assignEmployee} onChange={(event) => setAssignEmployee(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>
          <select aria-label="Assignment process" value={assignProcess} onChange={(event) => setAssignProcess(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2">{config.processes.map((process) => <option key={process.id} value={process.id}>{process.id} {process.name}</option>)}</select>
          <div className="mt-2 flex gap-2"><select aria-label="Assignment role" value={assignRole} onChange={(event) => setAssignRole(event.target.value as typeof assignRole)} className="rounded-lg border px-3 py-2"><option value="PRIMARY">PRIMARY</option><option value="BACKUP">BACKUP</option></select><input aria-label="Allocation percent" type="number" value={allocation} onChange={(event) => setAllocation(Number(event.target.value))} className="w-24 rounded-lg border px-3 py-2" /></div>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add assignment</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, coverage_rules: [...current.coverage_rules, { process_id: ruleProcess, min_staff: ruleMin, weekday: ruleWeekday === "" ? null : Number(ruleWeekday), date_from: null, date_to: null, priority: 1 }] } }), `Added coverage rule for ${ruleProcess}.`); }}>
          <h3 className="font-semibold">Add coverage rule</h3>
          <select aria-label="Rule process" value={ruleProcess} onChange={(event) => setRuleProcess(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.processes.map((process) => <option key={process.id} value={process.id}>{process.id}</option>)}</select>
          <div className="mt-2 flex gap-2"><input aria-label="Minimum staff" type="number" value={ruleMin} onChange={(event) => setRuleMin(Number(event.target.value))} className="w-24 rounded-lg border px-3 py-2" /><select aria-label="Weekday" value={ruleWeekday} onChange={(event) => setRuleWeekday(event.target.value)} className="rounded-lg border px-3 py-2"><option value="">Any day</option><option value="0">Monday</option><option value="6">Sunday</option></select></div>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add rule</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, holidays: [...current.holidays, { date: holidayDate, name: holidayName, scope: holidayBrand ? "BRAND" : "GLOBAL", brand_id: holidayBrand || null }] } }), `Added holiday ${holidayName}.`); }}>
          <h3 className="font-semibold">Add holiday</h3>
          <input aria-label="Holiday date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2" />
          <input aria-label="Holiday name" value={holidayName} onChange={(event) => setHolidayName(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2" />
          <select aria-label="Holiday brand" value={holidayBrand} onChange={(event) => setHolidayBrand(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2"><option value="">Global</option>{roster.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add holiday</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const leave: Leave = { employee_id: leaveEmployee, date_from: leaveFrom, date_to: leaveTo, type: "PLANNED", status: "PENDING" }; void roster.requestLeave(leave); }}>
          <h3 className="font-semibold">Request leave</h3>
          <select aria-label="Leave employee" value={leaveEmployee} onChange={(event) => setLeaveEmployee(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>
          <div className="mt-2 flex gap-2"><input aria-label="Leave from" value={leaveFrom} onChange={(event) => setLeaveFrom(event.target.value)} className="w-full rounded-lg border px-3 py-2" /><input aria-label="Leave to" value={leaveTo} onChange={(event) => setLeaveTo(event.target.value)} className="w-full rounded-lg border px-3 py-2" /></div>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white">Request leave</button>
        </form>
      </section>

      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4">
        <h3 className="font-semibold">Leaves</h3>
        <div className="mt-3 space-y-2 text-sm">
          {config.leaves.map((leave) => <div key={`${leave.employee_id}-${leave.date_from}-${leave.type}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas px-3 py-2">
            <span>{config.employees.find((employee) => employee.id === leave.employee_id)?.name} · {leave.type} · {leave.date_from} to {leave.date_to} · {leave.status}</span>
            {roster.role === "OPS_MANAGER" && leave.status === "PENDING" && <span className="flex gap-2"><button className="rounded bg-emerald-100 px-2 py-1" onClick={() => void roster.decideLeave(leave, "APPROVED")}>Approve</button><button className="rounded bg-rose-100 px-2 py-1" onClick={() => void roster.decideLeave(leave, "REJECTED")}>Reject</button></span>}
          </div>)}
        </div>
      </section>

      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4 text-sm">
        <h3 className="font-semibold">Pods, people, and rules already loaded</h3>
        <p className="mt-2 text-slate-600">{roster.pods.map((pod) => `${pod.name} lead ${config.employees.find((employee) => employee.id === pod.lead_employee_id)?.name}`).join(" · ")}</p>
        <p className="mt-2 text-slate-600">{config.employees.length} employees · {roster.brands.length} brands · {config.processes.length} processes · {config.assignments.length} assignments · {config.coverage_rules.length} rules · {config.holidays.length} holidays</p>
        <div className="mt-3 max-h-48 space-y-1 overflow-auto">
          {config.employees.slice(0, 12).map((employee) => {
            const preference = config.preferences.find((item) => item.employee_id === employee.id);
            return <p key={employee.id}>{employee.name} · {employee.pod_id} · preferred off {preference?.preferred_off_weekdays.join(",") || "none"}</p>;
          })}
        </div>
      </section>
    </div>
  );
}
