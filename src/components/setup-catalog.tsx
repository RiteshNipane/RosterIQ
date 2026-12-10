"use client";

import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { AppRole, Brand, EngineConfig, Pod } from "@/lib/types";

type RecordKind = "employee" | "pod" | "brand" | "process" | "rule" | "holiday";
type EditRecord = { kind: RecordKind; key: string; label: string; values: Record<string, string> };
type Props = {
  config: EngineConfig;
  brands: Brand[];
  pods: Pod[];
  role: AppRole;
  updateConfig: (recipe: (config: EngineConfig, brands: Brand[]) => { config: EngineConfig; brands: Brand[] }, message: string) => void;
  updatePods: (pods: Pod[]) => void;
};

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function SetupCatalog({ config, brands, pods, role, updateConfig, updatePods }: Props) {
  const [editing, setEditing] = useState<EditRecord | null>(null);
  const canManage = role === "OPS_MANAGER";
  const rows = useMemo(() => [
    {
      kind: "employee" as const,
      title: `Employees (${config.employees.length})`,
      entries: config.employees.map((item) => ({ key: item.id, label: item.name, detail: `${item.email ?? "No login email"} · ${pods.find((pod) => pod.id === item.pod_id)?.name ?? "No pod"} · ${item.active ? "Active" : "Inactive"}`, values: { name: item.name, email: item.email ?? "", pod_id: item.pod_id ?? "", active: String(item.active), max_consecutive_days: String(item.max_consecutive_days), weekly_offs_per_week: String(item.weekly_offs_per_week) } })),
    },
    {
      kind: "pod" as const,
      title: `Pods (${pods.length})`,
      entries: pods.map((item) => ({ key: item.id, label: item.name, detail: `Lead: ${config.employees.find((employee) => employee.id === item.lead_employee_id)?.name ?? "Unassigned"}`, values: { name: item.name, lead_employee_id: item.lead_employee_id } })),
    },
    {
      kind: "brand" as const,
      title: `Brands (${brands.length})`,
      entries: brands.map((item) => ({ key: item.id, label: item.name, detail: `${config.processes.filter((process) => process.brand_id === item.id).length} processes`, values: { name: item.name } })),
    },
    {
      kind: "process" as const,
      title: `Processes (${config.processes.length})`,
      entries: config.processes.map((item) => ({ key: item.id, label: item.name, detail: `${brands.find((brand) => brand.id === item.brand_id)?.name ?? item.brand_id} · ${item.calendar_type} · ${item.active ? "Active" : "Inactive"}`, values: { brand_id: item.brand_id, name: item.name, calendar_type: item.calendar_type, active: String(item.active) } })),
    },
    {
      kind: "rule" as const,
      title: `Coverage rules (${config.coverage_rules.length})`,
      entries: config.coverage_rules.map((item, index) => ({ key: String(index), label: `${item.min_staff} required · ${config.processes.find((process) => process.id === item.process_id)?.name ?? item.process_id}`, detail: item.date_from ? `${item.date_from} to ${item.date_to ?? "open"}` : item.weekday === null ? "Every operating day" : weekdays[item.weekday], values: { process_id: item.process_id, min_staff: String(item.min_staff), weekday: item.weekday === null ? "" : String(item.weekday), date_from: item.date_from ?? "", date_to: item.date_to ?? "", priority: String(item.priority) } })),
    },
    {
      kind: "holiday" as const,
      title: `Holidays (${config.holidays.length})`,
      entries: config.holidays.map((item, index) => ({ key: String(index), label: item.name, detail: `${item.date} · ${item.scope === "GLOBAL" ? "Global" : brands.find((brand) => brand.id === item.brand_id)?.name ?? "Brand"}`, values: { date: item.date, name: item.name, scope: item.scope, brand_id: item.brand_id ?? "" } })),
    },
  ], [brands, config, pods]);

  function beginEdit(kind: RecordKind, key: string, label: string, values: Record<string, string>) {
    setEditing({ kind, key, label, values: { ...values } });
  }

  function setValue(name: string, value: string) {
    setEditing((current) => current ? { ...current, values: { ...current.values, [name]: value } } : current);
  }

  function remove(kind: RecordKind, key: string, label: string) {
    if (kind === "employee" && config.employees.length <= 1) {
      window.alert("Keep at least one employee in the workspace.");
      return;
    }
    if (!canManage || !window.confirm(`Remove ${label}? Related records listed below will be removed too.`)) return;
    if (kind === "employee") {
      updateConfig((current, currentBrands) => ({
        brands: currentBrands,
        config: {
          ...current,
          employees: current.employees.filter((item) => item.id !== key),
          assignments: current.assignments.filter((item) => item.employee_id !== key),
          leaves: current.leaves.filter((item) => item.employee_id !== key),
          preferences: current.preferences.filter((item) => item.employee_id !== key),
        },
      }), `Removed employee ${label} and their assignments, leave, and preferences.`);
      updatePods(pods.map((pod) => pod.lead_employee_id === key ? { ...pod, lead_employee_id: "" } : pod));
    } else if (kind === "pod") {
      updatePods(pods.filter((item) => item.id !== key));
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, employees: current.employees.map((employee) => employee.pod_id === key ? { ...employee, pod_id: null } : employee) } }), `Removed pod ${label} and unassigned its employees.`);
    } else if (kind === "brand") {
      updateConfig((current, currentBrands) => {
        const processIds = new Set(current.processes.filter((item) => item.brand_id === key).map((item) => item.id));
        return {
          brands: currentBrands.filter((item) => item.id !== key),
          config: {
            ...current,
            processes: current.processes.filter((item) => item.brand_id !== key),
            assignments: current.assignments.filter((item) => !processIds.has(item.process_id)),
            coverage_rules: current.coverage_rules.filter((item) => !processIds.has(item.process_id)),
            holidays: current.holidays.filter((item) => item.brand_id !== key),
          },
        };
      }, `Removed brand ${label}, its processes, assignments, rules, and brand holidays.`);
    } else if (kind === "process") {
      updateConfig((current, currentBrands) => ({
        brands: currentBrands,
        config: {
          ...current,
          processes: current.processes.filter((item) => item.id !== key),
          assignments: current.assignments.filter((item) => item.process_id !== key),
          coverage_rules: current.coverage_rules.filter((item) => item.process_id !== key),
        },
      }), `Removed process ${label}, its assignments, and coverage rules.`);
    } else if (kind === "rule") {
      const index = Number(key);
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, coverage_rules: current.coverage_rules.filter((_item, itemIndex) => itemIndex !== index) } }), `Removed coverage rule ${label}.`);
    } else {
      const index = Number(key);
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, holidays: current.holidays.filter((_item, itemIndex) => itemIndex !== index) } }), `Removed holiday ${label}.`);
    }
    setEditing(null);
  }

  function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !canManage) return;
    const value = editing.values;
    if (editing.kind === "employee" && (!Number.isInteger(Number(value.max_consecutive_days)) || Number(value.max_consecutive_days) < 1 || Number(value.max_consecutive_days) > 31 || !Number.isInteger(Number(value.weekly_offs_per_week)) || Number(value.weekly_offs_per_week) < 0 || Number(value.weekly_offs_per_week) > 7)) {
      window.alert("Use 1–31 maximum consecutive days and 0–7 weekly offs.");
      return;
    }
    if (editing.kind === "rule" && (!Number.isInteger(Number(value.min_staff)) || Number(value.min_staff) < 0 || Number(value.min_staff) > config.employees.length)) {
      window.alert("Minimum staff must be a whole number within the current team size.");
      return;
    }
    if (editing.kind === "holiday" && value.scope === "BRAND" && !value.brand_id) {
      window.alert("Choose a brand for a brand-specific holiday.");
      return;
    }
    if (editing.kind === "employee") {
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, employees: current.employees.map((item) => item.id === editing.key ? { ...item, name: value.name.trim(), email: value.email.trim().toLowerCase(), pod_id: value.pod_id || null, active: value.active === "true", max_consecutive_days: Number(value.max_consecutive_days), weekly_offs_per_week: Number(value.weekly_offs_per_week) } : item) } }), `Updated employee ${value.name.trim()}.`);
    } else if (editing.kind === "pod") {
      const selectedLead = value.lead_employee_id;
      updatePods(pods.map((item) => item.id === editing.key ? { ...item, name: value.name.trim(), lead_employee_id: selectedLead } : item));
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, employees: current.employees.map((employee) => employee.id === selectedLead ? { ...employee, pod_id: editing.key } : employee) } }), `Updated pod ${value.name.trim()}.`);
    } else if (editing.kind === "brand") {
      updateConfig((current, currentBrands) => ({ brands: currentBrands.map((item) => item.id === editing.key ? { ...item, name: value.name.trim() } : item), config: current }), `Renamed brand ${value.name.trim()}.`);
    } else if (editing.kind === "process") {
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, processes: current.processes.map((item) => item.id === editing.key ? { ...item, brand_id: value.brand_id, name: value.name.trim(), calendar_type: value.calendar_type as typeof item.calendar_type, active: value.active === "true" } : item) } }), `Updated process ${value.name.trim()}.`);
    } else if (editing.kind === "rule") {
      const index = Number(editing.key);
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, coverage_rules: current.coverage_rules.map((item, itemIndex) => itemIndex === index ? { process_id: value.process_id, min_staff: Number(value.min_staff), weekday: value.weekday === "" ? null : Number(value.weekday), date_from: value.date_from || null, date_to: value.date_to || null, priority: Number(value.priority) } : item) } }), `Updated coverage rule for ${value.process_id}.`);
    } else {
      const index = Number(editing.key);
      updateConfig((current, currentBrands) => ({ brands: currentBrands, config: { ...current, holidays: current.holidays.map((item, itemIndex) => itemIndex === index ? { date: value.date, name: value.name.trim(), scope: value.scope as "GLOBAL" | "BRAND", brand_id: value.scope === "GLOBAL" ? null : value.brand_id || null } : item) } }), `Updated holiday ${value.name.trim()}.`);
    }
    setEditing(null);
  }

  function field(name: string, label: string, type = "text", required = true) {
    return <label className="block text-sm" key={name}>{label}<input type={type} required={required} value={editing?.values[name] ?? ""} onChange={(event) => setValue(name, event.target.value)} className="mt-1 w-full rounded-lg border border-emerald-950/15 bg-white px-3 py-2" /></label>;
  }

  function select(name: string, label: string, options: { value: string; label: string }[]) {
    return <label className="block text-sm" key={name}>{label}<select value={editing?.values[name] ?? ""} onChange={(event) => setValue(name, event.target.value)} className="mt-1 w-full rounded-lg border border-emerald-950/15 bg-white px-3 py-2">{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
  }

  return <>
    <section className="space-y-4 rounded-2xl border border-emerald-950/10 bg-white p-4">
      <div>
        <h3 className="font-semibold">Manage existing setup</h3>
        <p className="mt-1 text-sm text-slate-500">Edit or remove workspace records. Removing a brand or process also removes its dependent assignments and coverage rules.</p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {rows.map((group) => <div key={group.kind} className="rounded-xl border border-emerald-950/10 p-3">
          <h4 className="mb-2 font-medium">{group.title}</h4>
          <div className="max-h-64 space-y-2 overflow-auto">
            {group.entries.map((item) => <div key={item.key} className="flex items-center justify-between gap-3 rounded-lg bg-canvas px-3 py-2">
              <div className="min-w-0"><p className="truncate text-sm font-medium">{item.label}</p><p className="truncate text-xs text-slate-500">{item.detail}</p></div>
              <div className="flex shrink-0 gap-2">
                <button type="button" disabled={!canManage} onClick={() => beginEdit(group.kind, item.key, item.label, item.values)} className="rounded border px-2 py-1 text-xs disabled:opacity-50">Edit</button>
                <button type="button" disabled={!canManage} onClick={() => remove(group.kind, item.key, item.label)} className="rounded border border-rose-200 px-2 py-1 text-xs text-rose-800 disabled:opacity-50">Remove</button>
              </div>
            </div>)}
            {group.entries.length === 0 && <p className="py-4 text-center text-sm text-slate-500">No records yet.</p>}
          </div>
        </div>)}
      </div>
    </section>

    {editing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}>
      <form role="dialog" aria-modal="true" aria-label={`Edit ${editing.label}`} onSubmit={saveEdit} className="max-h-[90vh] w-full max-w-xl space-y-3 overflow-auto rounded-2xl bg-white p-5 shadow-xl">
        <div><h3 className="text-lg font-semibold">Edit {editing.kind}</h3><p className="text-sm text-slate-500">{editing.label}</p></div>
        {editing.kind === "employee" && <>
          {field("name", "Name")}{field("email", "Roster email", "email")}
          {select("pod_id", "Pod", [{ value: "", label: "No pod" }, ...pods.map((pod) => ({ value: pod.id, label: pod.name }))])}
          {select("active", "Status", [{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }])}
          {field("max_consecutive_days", "Maximum consecutive work days", "number")}{field("weekly_offs_per_week", "Weekly offs per calendar week", "number")}
        </>}
        {editing.kind === "pod" && <>{field("name", "Pod name")}{select("lead_employee_id", "Pod lead", [{ value: "", label: "Unassigned" }, ...config.employees.map((person) => ({ value: person.id, label: person.name }))])}</>}
        {editing.kind === "brand" && field("name", "Brand name")}
        {editing.kind === "process" && <>{select("brand_id", "Brand", brands.map((brand) => ({ value: brand.id, label: brand.name })))}{field("name", "Process name")}{select("calendar_type", "Operating calendar", [{ value: "ALL_365", label: "All 365 days" }, { value: "DAILY_EXCEPT_HOLIDAYS", label: "Daily except holidays" }, { value: "SUNDAYS_AND_HOLIDAYS_OFF", label: "Sundays and holidays off" }])}{select("active", "Status", [{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }])}</>}
        {editing.kind === "rule" && <>{select("process_id", "Process", config.processes.map((process) => ({ value: process.id, label: process.name })))}{field("min_staff", "Minimum staff", "number")}{select("weekday", "Weekday override", [{ value: "", label: "Every day" }, ...weekdays.map((day, index) => ({ value: String(index), label: day }))])}{field("date_from", "Date from", "date", false)}{field("date_to", "Date to", "date", false)}{field("priority", "Priority", "number")}</>}
        {editing.kind === "holiday" && <>{field("date", "Date", "date")}{field("name", "Holiday name")}{select("scope", "Scope", [{ value: "GLOBAL", label: "Global" }, { value: "BRAND", label: "Brand" }])}{select("brand_id", "Brand", [{ value: "", label: "No brand" }, ...brands.map((brand) => ({ value: brand.id, label: brand.name }))])}</>}
        <div className="flex justify-end gap-2 border-t pt-3"><button type="button" onClick={() => setEditing(null)} className="rounded-lg border px-3 py-2 text-sm">Cancel</button><button disabled={!canManage} className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Save changes</button></div>
      </form>
    </div>}
  </>;
}
