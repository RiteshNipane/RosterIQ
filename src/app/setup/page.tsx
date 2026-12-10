"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRoster } from "@/lib/roster-context";
import type { Leave } from "@/lib/types";
import { SetupCatalog } from "@/components/setup-catalog";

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
  const [editingAssignmentKey, setEditingAssignmentKey] = useState("");
  const [assignmentMessage, setAssignmentMessage] = useState("");
  const [ruleProcess, setRuleProcess] = useState("p21-ndr");
  const [ruleMin, setRuleMin] = useState(2);
  const [ruleWeekday, setRuleWeekday] = useState("0");
  const [holidayDate, setHolidayDate] = useState("2027-01-20");
  const [holidayName, setHolidayName] = useState("Sale support day");
  const [holidayBrand, setHolidayBrand] = useState("");
  const [leaveEmployee, setLeaveEmployee] = useState(roster.employeeId);
  const [leaveFrom, setLeaveFrom] = useState("2027-01-18");
  const [leaveTo, setLeaveTo] = useState("2027-01-18");
  const [employeeName, setEmployeeName] = useState("");
  const [employeePodId, setEmployeePodId] = useState(roster.pods[0]?.id ?? "");
  const [podName, setPodName] = useState("");
  const [podLeadId, setPodLeadId] = useState(roster.config?.employees[0]?.id ?? "");
  const [preferredEmployee, setPreferredEmployee] = useState(roster.employeeId);
  const [preferredOff, setPreferredOff] = useState("6");
  const [avoidDay, setAvoidDay] = useState("");
  const [ruleDateFrom, setRuleDateFrom] = useState("");
  const [ruleDateTo, setRuleDateTo] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [linkedEmployeeId, setLinkedEmployeeId] = useState(roster.config?.employees[0]?.id ?? "");
  const [linkedEmployeeEmail, setLinkedEmployeeEmail] = useState("");
  const [passwordEmployeeId, setPasswordEmployeeId] = useState(roster.config?.employees[0]?.id ?? "");
  const [employeePassword, setEmployeePassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);

  useEffect(() => {
    if (!roster.month) return;
    setHolidayDate((current) => current.startsWith(`${roster.month}-`) ? current : `${roster.month}-20`);
    setLeaveFrom((current) => current.startsWith(`${roster.month}-`) ? current : `${roster.month}-18`);
    setLeaveTo((current) => current.startsWith(`${roster.month}-`) ? current : `${roster.month}-18`);
  }, [roster.month]);

  if (!config) return null;
  function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAssignmentMessage("");
    if (!config) return;
    if (!Number.isInteger(allocation) || allocation < 1 || allocation > 100) {
      setAssignmentMessage("Allocation must be a whole number from 1 to 100.");
      return;
    }
    const oldKey = editingAssignmentKey;
    const [oldEmployeeId, oldProcessId] = oldKey ? oldKey.split("|") : ["", ""];
    const duplicate = config.assignments.some((assignment) =>
      assignment.employee_id === assignEmployee && assignment.process_id === assignProcess
      && !(assignment.employee_id === oldEmployeeId && assignment.process_id === oldProcessId)
    );
    if (duplicate) {
      setAssignmentMessage("This employee already has an assignment for that process. Edit the existing row instead.");
      return;
    }
    const assignment = { employee_id: assignEmployee, process_id: assignProcess, role: assignRole, allocation_pct: allocation };
    roster.updateConfig((current, brands) => ({
      brands,
      config: { ...current, assignments: [...current.assignments.filter((item) => item.employee_id !== oldEmployeeId || item.process_id !== oldProcessId), assignment] }
    }), `${oldKey ? "Updated" : "Added"} assignment for ${assignEmployee} on ${assignProcess}.`);
    setEditingAssignmentKey("");
    setAssignmentMessage("Assignment saved. Regenerate the draft to apply this staffing change.");
  }
  function editAssignment(employeeId: string, processId: string) {
    if (!config) return;
    const assignment = config.assignments.find((item) => item.employee_id === employeeId && item.process_id === processId);
    if (!assignment) return;
    setEditingAssignmentKey(`${employeeId}|${processId}`);
    setAssignEmployee(assignment.employee_id);
    setAssignProcess(assignment.process_id);
    setAssignRole(assignment.role);
    setAllocation(assignment.allocation_pct);
    setAssignmentMessage("");
  }
  function removeAssignment(employeeId: string, processId: string) {
    if (!config) return;
    roster.updateConfig((current, brands) => ({
      brands,
      config: { ...current, assignments: current.assignments.filter((item) => item.employee_id !== employeeId || item.process_id !== processId) }
    }), `Removed assignment for ${employeeId} from ${processId}.`);
    if (editingAssignmentKey === `${employeeId}|${processId}`) setEditingAssignmentKey("");
    setAssignmentMessage("Assignment removed. Regenerate the draft to apply this staffing change.");
  }
  const effectivePasswordEmployeeId = config.employees.find((employee) => employee.id === passwordEmployeeId && employee.active)?.id
    ?? config.employees.find((employee) => employee.active)?.id
    ?? "";

  async function handleSetEmployeePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordMessage("");
    if (employeePassword !== passwordConfirmation) {
      setPasswordMessage("The passwords do not match.");
      return;
    }
    setPasswordSaving(true);
    try {
      const response = await fetch("/api/employee-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: effectivePasswordEmployeeId, password: employeePassword })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not set this employee password.");
      setPasswordMessage("Password saved. Share the roster email and temporary password with the employee directly.");
      setEmployeePassword("");
      setPasswordConfirmation("");
    } catch (reason) {
      setPasswordMessage(reason instanceof Error ? reason.message : "Could not set this employee password.");
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Team setup</h2>
          <p className="text-sm text-slate-500">Changes autosave to the workspace database when configured and are sent to the Python engine. Regenerate after structural edits.</p>
        </div>
        {roster.role === "OPS_MANAGER" && <button className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white" onClick={() => void roster.regenerateSetup()}>Regenerate draft</button>}
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const id = `e${Date.now()}`; roster.updateConfig((current, brands) => ({ brands, config: { ...current, employees: [...current.employees, { id, name: employeeName || "New employee", email: employeeEmail.trim().toLowerCase(), pod_id: employeePodId || null, active: true, max_consecutive_days: 6, weekly_offs_per_week: 1 }] } }), `Added employee ${employeeName || "New employee"}.`); setEmployeeName(""); setEmployeeEmail(""); }}>
          <h3 className="font-semibold">Add employee</h3>
          <input aria-label="Employee name" required value={employeeName} onChange={(event) => setEmployeeName(event.target.value)} placeholder="Employee name" className="mt-3 w-full rounded-lg border px-3 py-2" />
          <input aria-label="Employee sign-in email" type="email" required value={employeeEmail} onChange={(event) => setEmployeeEmail(event.target.value)} placeholder="Google sign-in email" className="mt-2 w-full rounded-lg border px-3 py-2" />
          <select aria-label="Employee pod" value={employeePodId} onChange={(event) => setEmployeePodId(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2"><option value="">No pod</option>{roster.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}</select>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add employee</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const email = linkedEmployeeEmail.trim().toLowerCase(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, employees: current.employees.map((employee) => employee.id === linkedEmployeeId ? { ...employee, email } : employee) } }), `Linked sign-in email for ${linkedEmployeeId}.`); setLinkedEmployeeEmail(""); }}>
          <h3 className="font-semibold">Link an existing employee account</h3>
          <select aria-label="Existing employee" value={linkedEmployeeId} onChange={(event) => setLinkedEmployeeId(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}{employee.email ? ` · ${employee.email}` : ""}</option>)}</select>
          <input aria-label="Existing employee sign-in email" type="email" required value={linkedEmployeeEmail} onChange={(event) => setLinkedEmployeeEmail(event.target.value)} placeholder="Google sign-in email" className="mt-2 w-full rounded-lg border px-3 py-2" />
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Save account link</button>
          <p className="mt-2 text-xs text-slate-500">Google sign-in uses this exact account. Email/password sign-in uses the roster email and a password set below.</p>
        </form>
        {roster.role === "OPS_MANAGER" && <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => void handleSetEmployeePassword(event)}>
          <h3 className="font-semibold">Set employee sign-in password</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">Choose an employee and set a temporary password. Their roster email is the username; no email is sent.</p>
          <select aria-label="Employee for password setup" value={effectivePasswordEmployeeId} onChange={(event) => setPasswordEmployeeId(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">
            {config.employees.filter((employee) => employee.active).map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.email}</option>)}
          </select>
          <input aria-label="Temporary password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={employeePassword} onChange={(event) => setEmployeePassword(event.target.value)} placeholder="At least 12 characters" className="mt-2 w-full rounded-lg border px-3 py-2" />
          <input aria-label="Confirm temporary password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} placeholder="Confirm temporary password" className="mt-2 w-full rounded-lg border px-3 py-2" />
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white disabled:opacity-50" disabled={passwordSaving || !effectivePasswordEmployeeId}>{passwordSaving ? "Saving…" : "Set password"}</button>
          {passwordMessage && <p className="mt-2 text-sm" role="status">{passwordMessage}</p>}
        </form>}
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const id = `pod${Date.now()}`; roster.updatePods([...roster.pods, { id, name: podName || "New pod", lead_employee_id: podLeadId }]); setPodName(""); }}>
          <h3 className="font-semibold">Add pod</h3>
          <input aria-label="Pod name" required value={podName} onChange={(event) => setPodName(event.target.value)} placeholder="Pod name" className="mt-3 w-full rounded-lg border px-3 py-2" />
          <select aria-label="Pod lead" value={podLeadId} onChange={(event) => setPodLeadId(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add pod</button>
        </form>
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
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={saveAssignment}>
          <h3 className="font-semibold">{editingAssignmentKey ? "Edit assignment" : "Add assignment"}</h3>
          <select aria-label="Assignment employee" value={assignEmployee} onChange={(event) => setAssignEmployee(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>
          <select aria-label="Assignment process" value={assignProcess} onChange={(event) => setAssignProcess(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2">{config.processes.map((process) => <option key={process.id} value={process.id}>{process.id} {process.name}</option>)}</select>
          <div className="mt-2 flex gap-2"><select aria-label="Assignment role" value={assignRole} onChange={(event) => setAssignRole(event.target.value as typeof assignRole)} className="rounded-lg border px-3 py-2"><option value="PRIMARY">PRIMARY</option><option value="BACKUP">BACKUP</option></select><input aria-label="Allocation percent" type="number" min="1" max="100" step="1" value={allocation} onChange={(event) => setAllocation(Number(event.target.value))} className="w-24 rounded-lg border px-3 py-2" /></div>
          <div className="mt-3 flex flex-wrap gap-2"><button className="rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>{editingAssignmentKey ? "Save assignment" : "Add assignment"}</button>{editingAssignmentKey && <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => setEditingAssignmentKey("")}>Cancel edit</button>}</div>
          {assignmentMessage && <p className="mt-2 text-xs text-slate-600" role="status">{assignmentMessage}</p>}
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, coverage_rules: [...current.coverage_rules, { process_id: ruleProcess, min_staff: ruleMin, weekday: ruleDateFrom || ruleDateTo ? null : ruleWeekday === "" ? null : Number(ruleWeekday), date_from: ruleDateFrom || null, date_to: ruleDateTo || null, priority: ruleDateFrom || ruleDateTo ? 2 : 1 }] } }), `Added coverage rule for ${ruleProcess}.`); setRuleDateFrom(""); setRuleDateTo(""); }}>
          <h3 className="font-semibold">Add coverage rule</h3>
          <select aria-label="Rule process" value={ruleProcess} onChange={(event) => setRuleProcess(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.processes.map((process) => <option key={process.id} value={process.id}>{process.id}</option>)}</select>
          <div className="mt-2 flex gap-2"><input aria-label="Minimum staff" type="number" min="0" value={ruleMin} onChange={(event) => setRuleMin(Number(event.target.value))} className="w-24 rounded-lg border px-3 py-2" /><select aria-label="Weekday" value={ruleWeekday} onChange={(event) => setRuleWeekday(event.target.value)} className="rounded-lg border px-3 py-2"><option value="">Any day</option><option value="0">Monday</option><option value="1">Tuesday</option><option value="2">Wednesday</option><option value="3">Thursday</option><option value="4">Friday</option><option value="5">Saturday</option><option value="6">Sunday</option></select></div>
          <div className="mt-2 flex gap-2"><input aria-label="Rule date from" type="date" value={ruleDateFrom} onChange={(event) => setRuleDateFrom(event.target.value)} className="w-full rounded-lg border px-3 py-2" /><input aria-label="Rule date to" type="date" value={ruleDateTo} onChange={(event) => setRuleDateTo(event.target.value)} className="w-full rounded-lg border px-3 py-2" /></div>
          <p className="mt-1 text-xs text-slate-500">Set a date range for a date override; leave dates blank for weekday or default rules.</p>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add rule</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, preferences: [...current.preferences.filter((item) => item.employee_id !== preferredEmployee), { employee_id: preferredEmployee, preferred_off_weekdays: [Number(preferredOff)], avoid_weekdays: avoidDay === "" ? [] : [Number(avoidDay)] }] } }), `Updated weekly-off preferences for ${preferredEmployee}.`); }}>
          <h3 className="font-semibold">Employee preferences</h3>
          <select aria-label="Preference employee" value={preferredEmployee} onChange={(event) => setPreferredEmployee(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>
          <div className="mt-2 flex gap-2"><select aria-label="Preferred off weekday" value={preferredOff} onChange={(event) => setPreferredOff(event.target.value)} className="w-full rounded-lg border px-3 py-2">{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name, index) => <option key={name} value={index}>{name} preferred off</option>)}</select><select aria-label="Avoid work weekday" value={avoidDay} onChange={(event) => setAvoidDay(event.target.value)} className="w-full rounded-lg border px-3 py-2"><option value="">No avoid day</option>{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name, index) => <option key={name} value={index}>{name} avoid</option>)}</select></div>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Save preferences</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); roster.updateConfig((current, brands) => ({ brands, config: { ...current, holidays: [...current.holidays, { date: holidayDate, name: holidayName, scope: holidayBrand ? "BRAND" : "GLOBAL", brand_id: holidayBrand || null }] } }), `Added holiday ${holidayName}.`); }}>
          <h3 className="font-semibold">Add holiday</h3>
          <input aria-label="Holiday date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2" />
          <input aria-label="Holiday name" value={holidayName} onChange={(event) => setHolidayName(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2" />
          <select aria-label="Holiday brand" value={holidayBrand} onChange={(event) => setHolidayBrand(event.target.value)} className="mt-2 w-full rounded-lg border px-3 py-2"><option value="">Global</option>{roster.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white" disabled={roster.role !== "OPS_MANAGER"}>Add holiday</button>
        </form>
        <form className="rounded-2xl border border-emerald-950/10 bg-white p-4" onSubmit={(event) => { event.preventDefault(); const leave: Leave = { employee_id: roster.authEnabled && roster.role !== "OPS_MANAGER" ? roster.employeeId : leaveEmployee, date_from: leaveFrom, date_to: leaveTo, type: "PLANNED", status: "PENDING" }; void roster.requestLeave(leave); }}>
          <h3 className="font-semibold">Request leave</h3>
          {(!roster.authEnabled || roster.role === "OPS_MANAGER")
            ? <select aria-label="Leave employee" value={leaveEmployee} onChange={(event) => setLeaveEmployee(event.target.value)} className="mt-3 w-full rounded-lg border px-3 py-2">{config.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>
            : <p className="mt-3 rounded-lg bg-canvas px-3 py-2">Requesting for {config.employees.find((employee) => employee.id === roster.employeeId)?.name ?? "your linked account"}</p>}
          <div className="mt-2 flex gap-2"><input aria-label="Leave from" value={leaveFrom} onChange={(event) => setLeaveFrom(event.target.value)} className="w-full rounded-lg border px-3 py-2" /><input aria-label="Leave to" value={leaveTo} onChange={(event) => setLeaveTo(event.target.value)} className="w-full rounded-lg border px-3 py-2" /></div>
          <button className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white">Request leave</button>
        </form>
      </section>

      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-semibold">Assignments · {config.assignments.length}</h3><p className="text-xs text-slate-500">Add, edit role or allocation, and remove staffing links. Regenerate the draft after changes.</p></div>
        <div className="mt-3 max-h-[28rem] overflow-auto rounded-xl border border-emerald-950/10">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-canvas text-xs text-slate-500"><tr><th className="px-3 py-2">Employee</th><th className="px-3 py-2">Process</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Allocation</th><th className="px-3 py-2">Actions</th></tr></thead>
            <tbody>{config.assignments.map((assignment) => <tr key={`${assignment.employee_id}|${assignment.process_id}`} className="border-t border-emerald-950/10">
              <td className="px-3 py-2">{config.employees.find((employee) => employee.id === assignment.employee_id)?.name ?? assignment.employee_id}</td>
              <td className="px-3 py-2">{config.processes.find((process) => process.id === assignment.process_id)?.name ?? assignment.process_id}</td>
              <td className="px-3 py-2">{assignment.role}</td><td className="px-3 py-2">{assignment.allocation_pct}%</td>
              <td className="px-3 py-2"><div className="flex gap-2"><button type="button" disabled={roster.role !== "OPS_MANAGER"} className="rounded border px-2 py-1 text-xs disabled:opacity-50" onClick={() => editAssignment(assignment.employee_id, assignment.process_id)}>Edit</button><button type="button" disabled={roster.role !== "OPS_MANAGER"} className="rounded border border-rose-200 px-2 py-1 text-xs text-rose-800 disabled:opacity-50" onClick={() => removeAssignment(assignment.employee_id, assignment.process_id)}>Remove</button></div></td>
            </tr>)}</tbody>
          </table>
        </div>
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

      <SetupCatalog config={config} brands={roster.brands} pods={roster.pods} role={roster.role} updateConfig={roster.updateConfig} updatePods={roster.updatePods} />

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
