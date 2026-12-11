"use client";

import type { AppRole, Brand, CoverageCell, EngineConfig, Issue, Metrics, Pod, RosterCellDiff } from "@/lib/types";

type CoverageState = "MET" | "AT_MINIMUM" | "GAP" | "NOT_REQUIRED";

type InsightsProps = {
  config: EngineConfig;
  brands: Brand[];
  pods: Pod[];
  brandFilter: string;
  processFilter: string;
  coverage: CoverageCell[];
  issues: Issue[];
  metrics: Metrics | null;
  lastDiff: RosterCellDiff[];
  role: AppRole;
  podId: string;
  employeeId: string;
  onOpenCoverage: (cell: CoverageCell) => void;
  onOpenDiff: (item: RosterCellDiff) => void;
};

function coverageState(cell: CoverageCell | undefined): CoverageState {
  if (!cell || cell.required_staff <= 0) return "NOT_REQUIRED";
  if (cell.working_staff < cell.required_staff) return "GAP";
  if (cell.working_staff === cell.required_staff) return "AT_MINIMUM";
  return "MET";
}

const statePresentation: Record<CoverageState, { icon: string; label: string; tone: string }> = {
  MET: { icon: "✓", label: "Met", tone: "border-emerald-200 bg-emerald-50 text-emerald-950" },
  AT_MINIMUM: { icon: "=", label: "At minimum", tone: "border-amber-300 bg-amber-50 text-amber-950" },
  GAP: { icon: "!", label: "Gap", tone: "border-rose-300 bg-rose-50 text-rose-950" },
  NOT_REQUIRED: { icon: "–", label: "Not required", tone: "border-slate-200 bg-slate-50 text-slate-500" }
};

function statusName(status: string | null): string {
  return status ? status.replaceAll("_", " ").toLowerCase() : "none";
}

export function RosterInsights(props: InsightsProps) {
  const { config, brands, pods, brandFilter, processFilter, coverage, issues, metrics, lastDiff, role, podId, employeeId, onOpenCoverage, onOpenDiff } = props;
  const peopleAllowed = config.employees.filter((employee) => role === "OPS_MANAGER"
    || (role === "POD_LEAD" ? employee.pod_id === podId : employee.id === employeeId));
  const allowedEmployeeIds = new Set(peopleAllowed.map((employee) => employee.id));
  const processIds = new Set(config.assignments.filter((assignment) => allowedEmployeeIds.has(assignment.employee_id)).map((assignment) => assignment.process_id));
  const visibleProcesses = config.processes.filter((process) => process.active && processIds.has(process.id)
    && (!brandFilter || process.brand_id === brandFilter)
    && (!processFilter || process.id === processFilter));
  const brandNames = new Map(brands.map((brand) => [brand.id, brand.name]));
  const employeeNames = new Map(config.employees.map((employee) => [employee.id, employee.name]));
  const processRows = [...visibleProcesses].sort((left, right) =>
    (brandNames.get(left.brand_id) ?? left.brand_id).localeCompare(brandNames.get(right.brand_id) ?? right.brand_id)
      || left.name.localeCompare(right.name));
  const dates = [...new Set(coverage.filter((cell) => processIds.has(cell.process_id)).map((cell) => cell.date))].sort();
  const coverageByKey = new Map(coverage.map((cell) => [`${cell.process_id}|${cell.date}`, cell]));
  const errorKeys = new Set(issues.filter((issue) => issue.severity === "ERROR" && issue.process_id)
    .map((issue) => `${issue.process_id}|${issue.date}`));
  const scopedCoverage = coverage.filter((cell) => processIds.has(cell.process_id));
  const employeePodId = config.employees.find((employee) => employee.id === employeeId)?.pod_id;
  const scopedPodId = role === "POD_LEAD" ? podId : employeePodId;
  const scopedPods = role === "OPS_MANAGER" ? pods : pods.filter((pod) => pod.id === scopedPodId);
  const eligibleIds = new Set(metrics?.fairness_eligible_employee_ids ?? []);
  const dutyCounts = metrics?.sunday_holiday_duty_counts ?? {};
  const fairnessRows = scopedPods.map((pod) => {
    const eligible = config.employees.filter((employee) => employee.active && employee.pod_id === pod.id && eligibleIds.has(employee.id));
    const ineligible = config.employees.filter((employee) => employee.active && employee.pod_id === pod.id && !eligibleIds.has(employee.id));
    const total = eligible.reduce((sum, employee) => sum + (dutyCounts[employee.id] ?? 0), 0);
    const targetLow = eligible.length ? Math.floor(total / eligible.length) : 0;
    const targetHigh = eligible.length ? Math.ceil(total / eligible.length) : 0;
    const axisMax = Math.max(targetHigh, ...eligible.map((employee) => dutyCounts[employee.id] ?? 0), 1) + 1;
    return { pod, eligible, ineligible, targetLow, targetHigh, axisMax };
  });
  const holidaysByDate = new Map<string, string[]>();
  for (const holiday of config.holidays) {
    const affectsVisibleProcess = holiday.scope === "GLOBAL"
      || visibleProcesses.some((process) => process.brand_id === holiday.brand_id);
    if (!affectsVisibleProcess) continue;
    holidaysByDate.set(holiday.date, [...(holidaysByDate.get(holiday.date) ?? []), holiday.name]);
  }
  const slackByDate = dates.map((date) => {
    const dayRows = scopedCoverage.filter((cell) => cell.date === date && cell.required_staff > 0);
    return {
      date,
      count: dayRows.filter((cell) => cell.working_staff === cell.required_staff).length,
      gaps: dayRows.filter((cell) => cell.working_staff < cell.required_staff).length,
      holidayNames: holidaysByDate.get(date) ?? []
    };
  });
  const maxSlack = Math.max(1, ...slackByDate.map((day) => day.count));
  const scopedDiff = lastDiff.filter((item) => allowedEmployeeIds.has(item.employee_id));
  const diffCounts = {
    ADDED: scopedDiff.filter((item) => item.kind === "ADDED").length,
    CHANGED: scopedDiff.filter((item) => item.kind === "CHANGED").length,
    REMOVED: scopedDiff.filter((item) => item.kind === "REMOVED").length
  };

  return <div className="space-y-5" aria-label="Roster insights">
    <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="coverage-heatmap-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 id="coverage-heatmap-title" className="font-semibold">Coverage heatmap</h3><p className="mt-1 text-sm text-slate-600">Process by date · each button shows working staff / required staff.</p></div>
        <div className="flex flex-wrap gap-2 text-xs" aria-label="Coverage legend">
          {(Object.keys(statePresentation) as CoverageState[]).map((state) => <span key={state} className={`rounded-md border px-2 py-1 ${statePresentation[state].tone}`}><b aria-hidden="true" className="mr-1">{statePresentation[state].icon}</b>{statePresentation[state].label}</span>)}
        </div>
      </div>
      {visibleProcesses.length ? <div className="roster-scroll mt-3 max-h-[30rem] rounded-xl border border-emerald-950/10">
        <table className="min-w-max border-separate border-spacing-0 text-xs">
          <thead><tr><th scope="col" className="sticky-col z-[2] border-b border-r bg-white px-3 py-2 text-left">Brand · process</th>{dates.map((date) => <th scope="col" key={date} className="border-b bg-white px-1 py-2">{date.slice(8)}</th>)}</tr></thead>
          <tbody>{processRows.map((process) => <tr key={process.id}>
            <th scope="row" className="sticky-col border-b border-r bg-white px-3 py-1.5 text-left font-medium">{brandNames.get(process.brand_id) ?? process.brand_id} · {process.name}</th>
            {dates.map((date) => {
              const cell = coverageByKey.get(`${process.id}|${date}`);
              const state = coverageState(cell);
              const presentation = statePresentation[state];
              const required = cell?.required_staff ?? 0;
              const working = cell?.working_staff ?? 0;
              const hasIssue = errorKeys.has(`${process.id}|${date}`);
              const description = `${brandNames.get(process.brand_id) ?? process.brand_id}, ${process.name}, ${date}: ${presentation.label}, ${working} working / ${required} required${hasIssue ? ", hard error" : ""}`;
              return <td key={date} className="border-b px-0.5 py-1 text-center">
                <button type="button" disabled={!cell} onClick={() => cell && onOpenCoverage(cell)} title={description} aria-label={description} className={`flex min-h-10 min-w-10 flex-col items-center justify-center rounded border px-1 leading-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink disabled:cursor-default ${presentation.tone}`}>
                  <span aria-hidden="true" className="text-[11px] font-bold">{presentation.icon}</span>
                  <span className="mt-0.5 text-[9px]">{required > 0 ? `${working}/${required}` : "—"}</span>
                </button>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div> : <p className="mt-3 rounded-xl bg-canvas p-4 text-sm text-slate-600">No assigned processes are in scope for this account.</p>}
      <p className="mt-3 text-xs text-slate-500"><b>How to read this:</b> green ✓ is above minimum, amber = is exactly at minimum, red ! is below minimum, and — is a closed or non-required date. Select a cell to open its issue or jump to the roster grid.</p>
    </section>

    <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="slack-timeline-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 id="slack-timeline-title" className="font-semibold">At-minimum slack timeline</h3><p className="mt-1 text-sm text-slate-600">Process-days with no spare staff above the required minimum.</p></div><span className="text-xs text-slate-500">Scope: {role === "OPS_MANAGER" ? "company" : role === "POD_LEAD" ? "your pod" : "your assignments"}</span></div>
      <div className="mt-4 overflow-x-auto rounded-xl bg-canvas p-3">
        <div className="flex min-w-max items-end gap-1.5" role="group" aria-label="Daily count of process-days at minimum coverage">
          {slackByDate.map((day) => {
            const height = day.count ? Math.max(8, Math.round(day.count / maxSlack * 86)) : 3;
            const holiday = day.holidayNames.length > 0;
            const tooltip = `${day.date}: ${day.count} process-day(s) at minimum; ${day.gaps} coverage gap(s)${holiday ? `; holiday: ${day.holidayNames.join(", ")}` : ""}`;
            return <div key={day.date} role="img" tabIndex={0} title={tooltip} aria-label={tooltip} className="flex w-10 flex-col items-center rounded-md p-1 text-center outline-none focus-visible:ring-2 focus-visible:ring-ink">
              <span className="min-h-4 text-xs font-semibold tabular-nums">{day.count}</span>
              {holiday && <span className="rounded bg-indigo-100 px-1 text-[9px] font-bold text-indigo-900">H</span>}
              <span aria-hidden="true" className={`mt-1 block w-5 rounded-t ${day.count ? "bg-amber-500" : "bg-slate-300"}`} style={{ height }} />
              <span className="mt-1 text-[10px] text-slate-600">{day.date.slice(8)}</span>
              {day.gaps > 0 && <span className="text-[9px] font-bold text-rose-800">!{day.gaps}</span>}
            </div>;
          })}
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500"><b>How to read this:</b> taller amber bars mean more required process-days have exactly their minimum staffing; a red ! count marks hard coverage gaps, and H marks a configured holiday. Focus a day for its exact counts and holiday name.</p>
    </section>

    <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="fairness-dotplot-title">
      <div><h3 id="fairness-dotplot-title" className="font-semibold">Sunday and holiday duty by pod</h3><p className="mt-1 text-sm text-slate-600">Each point is one eligible employee; counts combine a Sunday or applicable holiday once per date.</p></div>
      {fairnessRows.length ? <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {fairnessRows.map(({ pod, eligible, ineligible, targetLow, targetHigh, axisMax }) => <article key={pod.id} className="rounded-xl border border-emerald-950/10 p-3">
          <div className="flex items-baseline justify-between gap-2"><h4 className="font-semibold">{pod.name}</h4><span className="text-xs text-slate-500">{eligible.length} eligible</span></div>
          {eligible.length ? <>
            <p className="mt-1 text-xs text-slate-500">Target band: {targetLow}–{targetHigh} duty date(s); max–min ≤ 1 where coverage allows.</p>
            <div className="mt-3 space-y-2">{eligible.map((employee) => {
              const count = dutyCounts[employee.id] ?? 0;
              const position = count / axisMax * 100;
              const bandStart = targetLow / axisMax * 100;
              const bandWidth = Math.max((targetHigh - targetLow) / axisMax * 100, 1.5);
              return <div key={employee.id} className="grid grid-cols-[minmax(0,8.5rem)_minmax(5rem,1fr)_2.5rem] items-center gap-2 text-xs">
                <span className="truncate" title={employee.name}>{employee.name}</span>
                <span role="group" aria-label={`${employee.name}: ${count} duty dates; target band ${targetLow} to ${targetHigh}`} className="relative h-7 rounded bg-slate-50">
                  <span aria-hidden="true" className="absolute inset-y-1 rounded bg-emerald-100" style={{ left: `${bandStart}%`, width: `${bandWidth}%` }} />
                  <button type="button" tabIndex={0} title={`${employee.name}: ${count} Sunday/holiday duty date(s); target ${targetLow}–${targetHigh}`} aria-label={`${employee.name}: ${count} Sunday or holiday duty date(s); target ${targetLow} to ${targetHigh}`} className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink" style={{ left: `${position}%` }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{count}</span>
              </div>;
            })}</div>
            <div className="ml-[8.75rem] mr-10 mt-1 flex justify-between text-[10px] text-slate-500"><span>0</span><span>{axisMax}</span></div>
          </> : <p className="mt-3 rounded-lg bg-canvas p-3 text-xs text-slate-600">No active employees in this pod are eligible for Sunday or holiday duty.</p>}
          {ineligible.length > 0 && <details className="mt-3 border-t border-emerald-950/10 pt-2 text-xs text-slate-500"><summary className="cursor-pointer">Not eligible (processes closed on Sundays/holidays) · {ineligible.length}</summary><ul className="mt-2 list-disc pl-5">{ineligible.map((employee) => <li key={employee.id}>{employee.name}</li>)}</ul></details>}
        </article>)}
      </div> : <p className="mt-3 text-sm text-slate-500">Fairness metrics are not available in this saved roster.</p>}
      <p className="mt-3 text-xs text-slate-500"><b>How to read this:</b> the pale band is the floor/ceiling of total eligible duty dates divided across eligible employees in that pod. Points outside it make an uneven distribution visible; actual coverage constraints can prevent the target.</p>
    </section>

    <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="roster-diff-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 id="roster-diff-title" className="font-semibold">Latest before/after roster diff</h3><p className="mt-1 text-sm text-slate-600">Cell changes from the latest generation, What-if, resolution, edit, or approved-leave update.</p></div><span className="text-xs text-slate-500">{scopedDiff.length} changed cells</span></div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs" aria-label="Roster diff legend">
        <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-sky-950">+ Added · {diffCounts.ADDED}</span>
        <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-amber-950">↔ Changed · {diffCounts.CHANGED}</span>
        <span className="rounded-md border border-slate-300 bg-slate-100 px-2 py-1 text-slate-800">− Removed · {diffCounts.REMOVED}</span>
      </div>
      {scopedDiff.length ? <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-emerald-950/10">
        <table className="w-full min-w-[520px] text-left text-xs"><thead className="sticky top-0 bg-canvas text-slate-600"><tr><th scope="col" className="p-2">Change</th><th scope="col" className="p-2">Employee</th><th scope="col" className="p-2">Date</th><th scope="col" className="p-2">Before</th><th scope="col" className="p-2">After</th></tr></thead>
          <tbody>{scopedDiff.map((item) => <tr key={`${item.employee_id}|${item.date}`} className="border-t border-emerald-950/10">
            <td className="p-1"><button type="button" onClick={() => onOpenDiff(item)} className="rounded px-2 py-1 font-semibold underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">{item.kind === "ADDED" ? "+ Added" : item.kind === "REMOVED" ? "− Removed" : "↔ Changed"}</button></td>
            <th scope="row" className="p-2 font-medium">{employeeNames.get(item.employee_id) ?? item.employee_id}</th><td className="p-2">{item.date}</td><td className="p-2">{statusName(item.before)}</td><td className="p-2">{statusName(item.after)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="mt-3 rounded-xl bg-canvas p-4 text-sm text-slate-600">No roster-cell changes are recorded for the latest action yet. Generate a plan, apply a What-if, or edit a cell to populate this diff.</p>}
      <p className="mt-3 text-xs text-slate-500"><b>How to read this:</b> before and after are the saved cell statuses; select a diff row to jump to that employee and date in the roster grid.</p>
    </section>
  </div>;
}
