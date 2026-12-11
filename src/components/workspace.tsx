"use client";

import { useEffect, useMemo, useState } from "react";
import { useRoster } from "@/lib/roster-context";
import { callEngine } from "@/lib/engine-client";
import type { Candidate, CoverageCell, EntryStatus, Issue } from "@/lib/types";

const statuses: EntryStatus[] = ["WORK", "WEEKLY_OFF", "HOLIDAY", "LEAVE", "COMPOFF"];
const labels: Record<EntryStatus, string> = { WORK: "W", WEEKLY_OFF: "Off", HOLIDAY: "Hol", LEAVE: "Lv", COMPOFF: "CO" };
const tones: Record<EntryStatus, string> = {
  WORK: "bg-emerald-50 text-emerald-900",
  WEEKLY_OFF: "bg-slate-100 text-slate-700",
  HOLIDAY: "bg-amber-50 text-amber-900",
  LEAVE: "bg-rose-50 text-rose-900",
  COMPOFF: "bg-violet-50 text-violet-900"
};
const chartTones: Record<EntryStatus, string> = {
  WORK: "bg-emerald-600",
  WEEKLY_OFF: "bg-slate-500",
  HOLIDAY: "bg-amber-500",
  LEAVE: "bg-rose-500",
  COMPOFF: "bg-violet-600"
};

type View = "company" | "pod" | "brand" | "process" | "employee";

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function Workspace() {
  const roster = useRoster();
  const [view, setView] = useState<View>("company");
  const [brandId, setBrandId] = useState("");
  const [processId, setProcessId] = useState("");
  const [selected, setSelected] = useState<{ employeeId: string; date: string } | null>(null);
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [issueBrand, setIssueBrand] = useState("");
  const [issueProcess, setIssueProcess] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [showGenerate, setShowGenerate] = useState(false);
  const [weights, setWeights] = useState<"fairness" | "preference">("fairness");
  const [explain, setExplain] = useState("");
  const [coverageRows, setCoverageRows] = useState<CoverageCell[]>([]);
  const [coverageLoading, setCoverageLoading] = useState(true);
  const [coverageError, setCoverageError] = useState("");
  const [fairnessPodId, setFairnessPodId] = useState(roster.podId);
  const [warningFilter, setWarningFilter] = useState<string | null>(null);
  const [showLowSlack, setShowLowSlack] = useState(false);

  const config = roster.config!;
  const canManageRoster = roster.role === "OPS_MANAGER";
  const demoGapIsCurrentMonth = roster.demoGap?.date.startsWith(`${config.month}-`) ?? false;
  const dates = useMemo(() => [...new Set(roster.entries.map((entry) => entry.date))].sort(), [roster.entries]);
  const entryMap = useMemo(() => new Map(roster.entries.map((entry) => [`${entry.employee_id}|${entry.date}`, entry])), [roster.entries]);
  const brandName = new Map(roster.brands.map((brand) => [brand.id, brand.name]));
  const processName = new Map(config.processes.map((process) => [process.id, `${brandName.get(process.brand_id) ?? process.brand_id} · ${process.name}`]));
  const brandProcessIds = new Set(config.processes.filter((process) => !brandId || process.brand_id === brandId).map((process) => process.id));

  const employees = config.employees.filter((employee) => {
    if (roster.role === "EMPLOYEE" && employee.id !== roster.employeeId) return false;
    if (roster.role === "POD_LEAD" && employee.pod_id !== roster.podId) return false;
    if (roster.role === "OPS_MANAGER" && view === "pod" && employee.pod_id !== roster.podId) return false;
    if (view === "employee" && employee.id !== roster.employeeId) return false;
    if (brandId && !config.assignments.some((assignment) => assignment.employee_id === employee.id && brandProcessIds.has(assignment.process_id))) return false;
    if (processId && !config.assignments.some((assignment) => assignment.employee_id === employee.id && assignment.process_id === processId)) return false;
    return true;
  });
  const visibleEmployeeIds = new Set(employees.map((employee) => employee.id));
  const statusMix = statuses.map((status) => ({
    status,
    count: roster.entries.filter((entry) => visibleEmployeeIds.has(entry.employee_id) && entry.status === status).length
  }));
  const visibleEntryCount = statusMix.reduce((total, item) => total + item.count, 0);

  const visibleIssues = roster.issues.filter((issue) =>
    (!issueBrand || issue.brand_id === issueBrand) && (!issueProcess || issue.process_id === issueProcess) && (!issueDate || issue.date === issueDate)
  );
  const errors = visibleIssues.filter((issue) => issue.severity === "ERROR");
  const warnings = visibleIssues.filter((issue) => issue.severity === "WARNING");
  const warningCounts = Array.from(warnings.reduce((counts, issue) => counts.set(issue.code, (counts.get(issue.code) ?? 0) + 1), new Map<string, number>()).entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const displayedWarnings = warnings.filter((issue) => (!warningFilter || issue.code === warningFilter) && (showLowSlack || issue.code !== "LOW_SLACK"));
  const displayedIssues = [...errors, ...displayedWarnings];
  const selectedEntry = selected ? entryMap.get(`${selected.employeeId}|${selected.date}`) : undefined;
  const focusEmployee = config.employees.find((employee) => employee.id === roster.employeeId);
  const defaultFairnessPodId = view === "pod" ? roster.podId : focusEmployee?.pod_id ?? roster.podId;
  const selectedFairnessPodId = view === "pod" ? roster.podId : fairnessPodId;
  const selectedFairnessPod = roster.pods.find((pod) => pod.id === selectedFairnessPodId) ?? roster.pods[0];
  const fairnessEligibleIds = new Set(roster.metrics?.fairness_eligible_employee_ids ?? []);
  const fairnessDuty = (employeeId: string) => roster.metrics?.sunday_holiday_duty_counts?.[employeeId] ?? 0;
  const fairnessPodRows = roster.pods.map((pod) => {
    const people = config.employees.filter((employee) => employee.active && employee.pod_id === pod.id);
    return {
      pod,
      eligible: people.filter((employee) => fairnessEligibleIds.has(employee.id)),
      ineligible: people.filter((employee) => !fairnessEligibleIds.has(employee.id))
    };
  });
  const selectedFairnessRow = fairnessPodRows.find((row) => row.pod.id === selectedFairnessPod?.id);

  useEffect(() => {
    setFairnessPodId(defaultFairnessPodId);
  }, [defaultFairnessPodId]);
  const preferenceRows = useMemo(() => {
    const outcomes = roster.metrics?.preference_outcomes ?? [];
    const names = new Map(config.employees.map((employee) => [employee.id, employee.name]));
    const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const reasonNames: Record<string, string> = {
      COVERAGE_REQUIRED: "Coverage required",
      SOLE_OWNER_365_DAY: "Only owner needed on a 365-day process",
      FLOATER_CAP_REACHED: "Floater backup cap reached",
      FAIRNESS_TRADEOFF: "Fairness trade-off",
      WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE: "Preferred date fixed by holiday or leave",
      MAX_CONSECUTIVE_DAYS: "Would exceed consecutive-day limit",
      MANUAL_LOCKED: "Relevant dates are locked",
      NO_WEEKLY_OFF_AVAILABLE: "No movable weekly off that week",
      NO_PREFERENCE_OPPORTUNITY: "No preferred weekday in this partial week",
      NO_PREFERENCE: "No preferred weekday configured"
    };
    const grouped = new Map<string, typeof outcomes>();
    for (const outcome of outcomes) {
      if (outcome.reason === "NO_PREFERENCE" || outcome.preferred_weekdays.length === 0) continue;
      grouped.set(outcome.employee_id, [...(grouped.get(outcome.employee_id) ?? []), outcome]);
    }
    return Array.from(grouped.entries()).map(([employeeId, employeeOutcomes]) => {
      const eligible = employeeOutcomes.filter((outcome) => outcome.opportunity);
      const honored = eligible.filter((outcome) => outcome.honored).length;
      const missed = eligible.filter((outcome) => !outcome.honored);
      const reasonCounts = new Map<string, number>();
      for (const outcome of missed) reasonCounts.set(outcome.reason, (reasonCounts.get(outcome.reason) ?? 0) + 1);
      const topReason = Array.from(reasonCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
        ?? (eligible.length ? "HONORED" : employeeOutcomes.find((outcome) => !outcome.opportunity)?.reason ?? "NO_PREFERENCE_OPPORTUNITY");
      const weekdays = employeeOutcomes[0]?.preferred_weekdays ?? [];
      return {
        employeeId,
        name: names.get(employeeId) ?? employeeOutcomes[0]?.employee_name ?? employeeId,
        preference: weekdays.map((weekday) => weekdayNames[weekday] ?? String(weekday)).join(", "),
        honored,
        opportunities: eligible.length,
        topReason: topReason === "HONORED" ? "All eligible weeks honoured" : reasonNames[topReason] ?? topReason.replace(/_/g, " ").toLowerCase()
      };
    }).sort((a, b) => {
      if (!a.opportunities) return b.opportunities ? 1 : a.name.localeCompare(b.name);
      if (!b.opportunities) return -1;
      return a.honored / a.opportunities - b.honored / b.opportunities || a.name.localeCompare(b.name);
    });
  }, [config.employees, roster.metrics?.preference_outcomes]);

  useEffect(() => {
    let cancelled = false;
    setCoverageLoading(true);
    setCoverageError("");
    callEngine<{ coverage: CoverageCell[] }>({ op: "coverage", config, entries: roster.entries })
      .then((result) => { if (!cancelled) setCoverageRows(result.coverage); })
      .catch((reason: unknown) => { if (!cancelled) setCoverageError(reason instanceof Error ? reason.message : "Coverage details could not be loaded."); })
      .finally(() => { if (!cancelled) setCoverageLoading(false); });
    return () => { cancelled = true; };
  }, [config, roster.entries]);

  async function openIssue(issue: Issue) {
    setActiveIssue(issue);
    setSelected({ employeeId: issue.employee_id || roster.demoGap?.employee_id || roster.employeeId, date: issue.date });
    document.getElementById(`cell-${issue.employee_id || "gap"}-${issue.date}`)?.scrollIntoView({ block: "center", inline: "center" });
    try {
      setCandidates(await roster.loadCandidates(issue));
    } catch {
      setCandidates([]);
    }
  }

  function exportCsv() {
    const lines = ["employee_id,employee_name,date,status,locked,source"];
    for (const entry of roster.entries) {
      const name = config.employees.find((employee) => employee.id === entry.employee_id)?.name ?? entry.employee_id;
      lines.push([entry.employee_id, `"${name}"`, entry.date, entry.status, entry.locked, entry.source].join(","));
    }
    download(`rosteriq-${roster.month}.csv`, lines.join("\n"), "text/csv");
  }

  function exportExcel() {
    const rows = roster.entries.map((entry) => {
      const name = config.employees.find((employee) => employee.id === entry.employee_id)?.name ?? entry.employee_id;
      return `<Row><Cell><Data ss:Type="String">${entry.employee_id}</Data></Cell><Cell><Data ss:Type="String">${name}</Data></Cell><Cell><Data ss:Type="String">${entry.date}</Data></Cell><Cell><Data ss:Type="String">${entry.status}</Data></Cell></Row>`;
    }).join("");
    const xml = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Roster"><Table><Row><Cell><Data ss:Type="String">employee_id</Data></Cell><Cell><Data ss:Type="String">name</Data></Cell><Cell><Data ss:Type="String">date</Data></Cell><Cell><Data ss:Type="String">status</Data></Cell></Row>${rows}</Table></Worksheet></Workbook>`;
    download(`rosteriq-${roster.month}.xls`, xml, "application/vnd.ms-excel");
  }

  const brandProcesses = config.processes.filter((process) => !brandId || process.brand_id === brandId);
  const coverageProcesses = brandProcesses.filter((process) => process.active && (!processId || process.id === processId));
  const coverageByKey = new Map(coverageRows.map((cell) => [`${cell.process_id}|${cell.date}`, cell]));
  const gapDates = new Set(roster.issues.filter((issue) => issue.severity === "ERROR").map((issue) => issue.date));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Monthly coverage plan</h2>
          <p className="text-sm text-slate-500">Python engine · separate validator · {roster.metrics?.warning_count ?? 0} warnings · fairness {roster.metrics?.fairness_score ?? "—"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {roster.role === "OPS_MANAGER" && <button className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={roster.busy} onClick={() => setShowGenerate(true)}>Generate</button>}
          <button className="rounded-lg border border-emerald-950/10 bg-white px-4 py-2 text-sm" onClick={exportCsv}>CSV</button>
          <button className="rounded-lg border border-emerald-950/10 bg-white px-4 py-2 text-sm" onClick={exportExcel}>Excel</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Coverage met", roster.metrics ? `${roster.metrics.coverage_pct}%` : "—"],
          ["Hard errors", roster.metrics ? String(roster.metrics.error_count) : "—"],
          ["Fairness", roster.metrics ? `${roster.metrics.fairness_score}/100` : "—"],
          ["Preferences", roster.metrics ? `${roster.metrics.preference_satisfaction_pct}%` : "—"]
        ].map(([label, value]) => <article key={label} className="rounded-2xl border border-emerald-950/10 bg-white p-4"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></article>)}
      </div>

      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="preference-explanation-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="preference-explanation-title" className="font-semibold">Why preferences are {roster.metrics?.preference_satisfaction_pct ?? 0}%</h3>
          <p className="text-xs text-slate-500">{roster.metrics?.preferred_offs_honored ?? 0} honoured / {roster.metrics?.preference_opportunities ?? 0} eligible weeks</p>
        </div>
        <p className="mt-2 text-sm text-slate-600">Coverage is mandatory; preferences are soft and yield when a brand would be uncovered.</p>
        <p className="mt-1 text-xs text-slate-500">The KPI is honoured preferred weekly offs ÷ eligible preferred-off weeks. Weeks with no available preferred date because of approved leave, a holiday, or a lock are excluded. Avoid weekdays are tracked separately.</p>
        {preferenceRows.length ? <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="py-2 pr-3">Employee</th><th className="py-2 pr-3">Preferred off</th><th className="py-2 pr-3">Honoured weeks</th><th className="py-2">Top reason when missed</th></tr></thead>
            <tbody>{preferenceRows.map((row) => <tr key={row.employeeId} className="border-t border-emerald-950/10"><th scope="row" className="py-2 pr-3 font-medium">{row.name}</th><td className="py-2 pr-3">{row.preference}</td><td className="py-2 pr-3">{row.opportunities ? `${row.honored} of ${row.opportunities}` : "No eligible weeks"}</td><td className="py-2">{row.topReason}</td></tr>)}</tbody>
          </table>
        </div> : config.preferences.some((preference) => preference.preferred_off_weekdays.length > 0)
          && !Array.isArray(roster.metrics?.preference_outcomes)
          ? <p className="mt-3 text-sm text-slate-500">Preference explanations are not saved with this roster version yet. Regenerate the roster to refresh them.</p>
          : config.preferences.some((preference) => preference.preferred_off_weekdays.length > 0)
            ? <p className="mt-3 text-sm text-slate-500">No active employee has an eligible preferred-off week in this roster.</p>
            : <p className="mt-3 text-sm text-slate-500">No preferred weekly-off days are configured for active employees.</p>}
      </section>

      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="roster-status-mix-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="roster-status-mix-title" className="font-semibold">Roster status mix</h3>
          <p className="text-xs text-slate-500">{visibleEntryCount.toLocaleString()} daily entries in this view</p>
        </div>
        <div className="mt-3 flex h-4 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={statusMix.map(({ status, count }) => `${status === "WORK" ? "Work" : status.replace(/_/g, " ")}: ${count}`).join(", ")}>
          {statusMix.filter((item) => item.count > 0).map(({ status, count }) => <span key={status} title={`${status.replace(/_/g, " ")}: ${count}`} className={chartTones[status]} style={{ width: `${(count / Math.max(visibleEntryCount, 1)) * 100}%` }} />)}
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 xl:grid-cols-5">
          {statusMix.map(({ status, count }) => <li key={status} className="flex items-center gap-2 text-slate-600">
            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${chartTones[status]}`} />
            <span>{status.replace(/_/g, " ")}</span>
            <span className="ml-auto font-medium text-ink">{count.toLocaleString()}</span>
          </li>)}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {(["company", "pod", "brand", "process", "employee"] as View[]).map((item) => <button key={item} onClick={() => setView(item)} className={`rounded-full px-3 py-1.5 text-xs capitalize ${view === item ? "bg-ink text-white" : "bg-white text-slate-600"}`}>{item}</button>)}
        <select aria-label="Company selection" value={brandId} onChange={(event) => { setBrandId(event.target.value); setProcessId(""); }} className="rounded-lg border border-emerald-950/10 bg-white px-2 py-1.5 text-sm"><option value="">All companies</option>{roster.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select>
        <select aria-label="Process filter" value={processId} onChange={(event) => setProcessId(event.target.value)} className="rounded-lg border border-emerald-950/10 bg-white px-2 py-1.5 text-sm"><option value="">All processes</option>{brandProcesses.map((process) => <option key={process.id} value={process.id}>{processName.get(process.id)}</option>)}</select>
      </div>
      <p className="text-xs text-slate-500">Showing {employees.length} employees · {brandId ? brandName.get(brandId) : "all companies"}</p>

      {(view === "brand" || view === "process") && <section className="rounded-2xl border border-emerald-950/10 bg-white p-4 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div><h3 className="font-semibold">Daily required vs working coverage</h3><p className="mt-1 text-xs text-slate-500">{view === "process" && processId ? processName.get(processId) : brandId ? brandName.get(brandId) : "All companies"} · each cell shows working staff / required staff</p></div>
          <div className="flex gap-3 text-xs text-slate-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-500" />Met</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-rose-500" />Below minimum</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate-300" />Not required</span></div>
        </div>
        {coverageLoading && <p className="mt-3 rounded-lg bg-canvas p-3 text-xs text-slate-600">Calculating date-level coverage…</p>}
        {coverageError && <p className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800" role="alert">{coverageError}</p>}
        {!coverageLoading && !coverageError && <div className="roster-scroll mt-3 rounded-xl border border-emerald-950/10">
          <table className="min-w-max border-separate border-spacing-0 text-xs">
            <thead><tr><th className="sticky-col border-b border-r bg-white px-3 py-2 text-left">Process</th>{dates.map((date) => <th key={date} className="border-b px-2 py-2">{date.slice(8)}</th>)}</tr></thead>
            <tbody>{coverageProcesses.map((process) => <tr key={process.id}>
              <th className="sticky-col border-b border-r bg-white px-3 py-2 text-left font-medium" title={`${processName.get(process.id)} · ${process.calendar_type}`}>{process.name}</th>
              {dates.map((date) => {
                const cell = coverageByKey.get(`${process.id}|${date}`);
                const required = cell?.required_staff ?? 0;
                const working = cell?.working_staff ?? 0;
                const className = required === 0 ? "bg-slate-50 text-slate-400" : working < required ? "bg-rose-100 font-semibold text-rose-900" : "bg-emerald-50 text-emerald-900";
                return <td key={date} className={`border-b px-2 py-2 text-center ${className}`} title={required ? `${process.name} · ${date}: ${working} working / ${required} required` : `${process.name} · ${date}: coverage not required`}>{required ? `${working}/${required}` : "—"}</td>;
              })}
            </tr>)}</tbody>
          </table>
          {!coverageProcesses.length && <p className="p-3 text-xs text-slate-500">No active processes match these filters.</p>}
        </div>}
        {view === "brand" && <div className="mt-3 space-y-1 text-xs text-slate-500">{coverageProcesses.map((process) => {
          const backups = config.assignments.filter((assignment) => assignment.process_id === process.id && assignment.role === "BACKUP").map((assignment) => config.employees.find((employee) => employee.id === assignment.employee_id)?.name).filter(Boolean);
          return <p key={process.id}>{process.name} · {process.calendar_type} · backups {backups.join(", ") || "none"}</p>;
        })}</div>}
      </section>}

      {view === "employee" && focusEmployee && <section className="rounded-2xl border border-emerald-950/10 bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold">{focusEmployee.name}</h3>
            <p className="text-slate-500">Weekly offs {roster.metrics?.weekly_off_counts[focusEmployee.id] ?? 0} · Sundays worked {roster.metrics?.sunday_duty_counts[focusEmployee.id] ?? 0} · Holiday duty {roster.metrics?.holiday_duty_counts[focusEmployee.id] ?? 0}</p>
          </div>
          {canManageRoster && demoGapIsCurrentMonth && roster.demoGap && <button className="rounded-lg bg-amber-100 px-3 py-2 text-amber-950" onClick={() => void roster.runWhatIf()}>What if? {roster.demoGap.employee_name} leave on {roster.demoGap.date}</button>}
        </div>
        <p className="mt-2 text-slate-600">{demoGapIsCurrentMonth ? roster.demoGap?.note : `The seeded absence scenario is in ${roster.demoGap?.date.slice(0, 7)}. Switch to that month to replay it.`}</p>
      </section>}

      <section className="rounded-2xl border border-emerald-950/10 bg-white p-4" aria-labelledby="fairness-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="fairness-title" className="font-semibold">Sunday and holiday duty fairness</h3>
          {view !== "company" && roster.pods.length > 1 && <label className="flex items-center gap-2 text-sm">Pod
            <select aria-label="Fairness pod" value={selectedFairnessPod?.id ?? ""} onChange={(event) => setFairnessPodId(event.target.value)} className="rounded-lg border border-emerald-950/10 bg-white px-2 py-1.5">
              {roster.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
            </select>
          </label>}
        </div>
        <details className="mt-2 rounded-lg bg-canvas px-3 py-2 text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-ink">ⓘ How fairness is calculated</summary>
          <p className="mt-2">Eligible employees have at least one assigned process-day requiring Sunday or applicable holiday coverage this month. Duty counts each WORK date that is a Sunday or an applicable holiday once. Fairness score = max(0, 100 − 12 × the largest within-pod (maximum duty − minimum duty)). Target: the max–min duty difference is at most 1 within a pod where coverage allows.</p>
        </details>
        {!Array.isArray(roster.metrics?.fairness_eligible_employee_ids) || !roster.metrics?.sunday_holiday_duty_counts
          ? <p className="mt-3 text-sm text-slate-500">Fairness details are not available in this saved roster version yet.</p>
          : view === "company"
            ? <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {fairnessPodRows.map((row) => {
                const maxDuty = Math.max(1, ...row.eligible.map((employee) => fairnessDuty(employee.id)));
                return <article key={row.pod.id} className="rounded-xl border border-emerald-950/10 p-3">
                  <div className="flex items-baseline justify-between gap-2"><h4 className="font-semibold">{row.pod.name}</h4><span className="text-xs text-slate-500">{row.eligible.length} eligible</span></div>
                  <p className="mt-1 text-xs text-slate-500">Target: max–min ≤ 1 where coverage allows</p>
                  <div className="mt-3 space-y-2">{row.eligible.map((employee) => {
                    const count = fairnessDuty(employee.id);
                    return <div key={employee.id} className="grid grid-cols-[minmax(0,1fr)_70px_44px] items-center gap-2 text-xs">
                      <span className="truncate" title={employee.name}>{employee.name}</span>
                      <span role="meter" aria-label={`${employee.name}: ${count} Sunday or holiday duties`} aria-valuemin={0} aria-valuemax={maxDuty} aria-valuenow={count} className="h-2 overflow-hidden rounded bg-emerald-100"><span aria-hidden="true" className="block h-full rounded bg-moss" style={{ width: `${(count / maxDuty) * 100}%` }} /></span>
                      <span className="text-right">{count} day{count === 1 ? "" : "s"}</span>
                    </div>;
                  })}</div>
                  {row.ineligible.length > 0 && <details className="mt-3 border-t border-emerald-950/10 pt-2 text-xs text-slate-500"><summary className="cursor-pointer">Not eligible (processes closed on Sundays/holidays) · {row.ineligible.length}</summary><ul className="mt-2 list-disc pl-5">{row.ineligible.map((employee) => <li key={employee.id}>{employee.name}</li>)}</ul></details>}
                  {!row.eligible.length && !row.ineligible.length && <p className="mt-3 text-xs text-slate-500">No active employees in this pod.</p>}
                </article>;
              })}
            </div>
            : selectedFairnessRow ? (() => {
              const maxDuty = Math.max(1, ...selectedFairnessRow.eligible.map((employee) => fairnessDuty(employee.id)));
              return <div className="mt-3 max-w-2xl rounded-xl border border-emerald-950/10 p-3">
                <div className="flex items-baseline justify-between gap-2"><h4 className="font-semibold">{selectedFairnessRow.pod.name}</h4><span className="text-xs text-slate-500">{selectedFairnessRow.eligible.length} eligible</span></div>
                <p className="mt-1 text-xs text-slate-500">Target: max–min ≤ 1 where coverage allows</p>
                <div className="mt-3 space-y-2">{selectedFairnessRow.eligible.map((employee) => {
                  const count = fairnessDuty(employee.id);
                  return <div key={employee.id} className="grid grid-cols-[minmax(0,1fr)_1fr_70px] items-center gap-2 text-xs">
                    <span>{employee.name}</span>
                    <span role="meter" aria-label={`${employee.name}: ${count} Sunday or holiday duties`} aria-valuemin={0} aria-valuemax={maxDuty} aria-valuenow={count} className="h-2 overflow-hidden rounded bg-emerald-100"><span aria-hidden="true" className="block h-full rounded bg-moss" style={{ width: `${(count / maxDuty) * 100}%` }} /></span>
                    <span className="text-right">{count} day{count === 1 ? "" : "s"}</span>
                  </div>;
                })}</div>
                {selectedFairnessRow.ineligible.length > 0 && <details className="mt-3 border-t border-emerald-950/10 pt-2 text-xs text-slate-500"><summary className="cursor-pointer">Not eligible (processes closed on Sundays/holidays) · {selectedFairnessRow.ineligible.length}</summary><ul className="mt-2 list-disc pl-5">{selectedFairnessRow.ineligible.map((employee) => <li key={employee.id}>{employee.name}</li>)}</ul></details>}
                {!selectedFairnessRow.eligible.length && <p className="mt-3 text-xs text-slate-500">No employees in this pod are eligible for Sunday or holiday duty this month.</p>}
              </div>;
            })() : <p className="mt-3 text-sm text-slate-500">No pod is available for this account.</p>}
      </section>

      <div className="roster-scroll rounded-2xl border border-emerald-950/10 bg-white">
        <table className="min-w-max border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky-col border-b border-r px-3 py-2 text-left">Employee</th>
              {dates.map((date) => <th key={date} className={`border-b px-2 py-2 ${gapDates.has(date) ? "text-rose-700" : ""}`}>{date.slice(8)}{gapDates.has(date) ? " !" : ""}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th className="sticky-col border-b border-r px-3 py-2 text-left font-medium">Coverage</th>
              {dates.map((date) => <td key={date} className={`border-b px-2 py-2 text-center ${gapDates.has(date) ? "bg-rose-100 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{gapDates.has(date) ? "Gap" : "Met"}</td>)}
            </tr>
            {employees.map((employee) => <tr key={employee.id}>
              <th className="sticky-col border-b border-r px-3 py-2 text-left font-medium">{employee.name}</th>
              {dates.map((date) => {
                const entry = entryMap.get(`${employee.id}|${date}`);
                const status = entry?.status ?? "WORK";
                return <td key={date} id={`cell-${employee.id}-${date}`} className="border-b p-1"><button aria-label={`${employee.name} ${date} ${status}${entry?.locked ? " locked" : ""}`} onClick={() => setSelected({ employeeId: employee.id, date })} className={`w-12 rounded px-1 py-1 ${tones[status]} ${selected?.employeeId === employee.id && selected.date === date ? "ring-2 ring-ink" : ""}`}>{labels[status]}{entry?.locked ? " •" : ""}</button></td>;
              })}
            </tr>)}
          </tbody>
        </table>
        {!employees.length && <p className="p-4 text-sm text-slate-500">No employees match this view.</p>}
      </div>

      {canManageRoster && selected && selectedEntry && <section className="rounded-2xl border border-emerald-950/10 bg-white p-4 text-sm">
        <h3 className="font-semibold">Edit {config.employees.find((employee) => employee.id === selected.employeeId)?.name} on {selected.date}</h3>
        <p className="mt-1 text-slate-500">Status {selectedEntry.status}{selectedEntry.locked ? " · locked" : ""} · source {selectedEntry.source}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {statuses.map((status) => <button key={status} className="rounded-lg border border-emerald-950/10 px-3 py-1.5" onClick={() => void roster.editCell(selected.employeeId, selected.date, status)}>{labels[status]} {status}</button>)}
          <button className="rounded-lg border border-emerald-950/10 px-3 py-1.5" onClick={() => void roster.editCell(selected.employeeId, selected.date, selectedEntry.status, !selectedEntry.locked)}>{selectedEntry.locked ? "Unlock" : "Lock"}</button>
        </div>
      </section>}

      <section className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-2xl border border-emerald-950/10 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Issues · {errors.length} errors · {warnings.length} warnings</h3>
            <div className="flex gap-2">
              <select aria-label="Issue brand" value={issueBrand} onChange={(event) => setIssueBrand(event.target.value)} className="rounded border px-2 py-1 text-xs"><option value="">All brands</option>{roster.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select>
              <input aria-label="Issue date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} placeholder="YYYY-MM-DD" className="w-28 rounded border px-2 py-1 text-xs" />
              <select aria-label="Issue process" value={issueProcess} onChange={(event) => setIssueProcess(event.target.value)} className="rounded border px-2 py-1 text-xs"><option value="">All processes</option>{config.processes.map((process) => <option key={process.id} value={process.id}>{process.id}</option>)}</select>
            </div>
          </div>
          <div className="mt-3 rounded-xl bg-canvas p-3">
            <p className="text-xs font-semibold">Warnings by type</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {warningCounts.map(([code, count]) => <button key={code} aria-pressed={warningFilter === code} onClick={() => {
                setWarningFilter((current) => current === code ? null : code);
                if (code === "LOW_SLACK") setShowLowSlack(true);
              }} className={`rounded-full border px-2.5 py-1 text-xs ${warningFilter === code ? "border-ink bg-ink text-white" : "border-emerald-950/10 bg-white text-slate-700"}`}>{code} {count}</button>)}
              {!warningCounts.length && <span className="text-xs text-slate-500">No warnings in this filter.</span>}
            </div>
            {warningCounts.some(([code]) => code === "LOW_SLACK") && <p className="mt-2 text-xs text-slate-600">LOW_SLACK means staffing is exactly at the required minimum on the reported date; it is an at-minimum day, not a coverage problem. {showLowSlack
              ? <button className="font-semibold underline" onClick={() => { setShowLowSlack(false); if (warningFilter === "LOW_SLACK") setWarningFilter(null); }}>Hide low-slack days</button>
              : <button className="font-semibold underline" onClick={() => { setWarningFilter("LOW_SLACK"); setShowLowSlack(true); }}>Show low-slack days ({warningCounts.find(([code]) => code === "LOW_SLACK")?.[1] ?? 0})</button>}</p>}
          </div>
          <div className="mt-3 max-h-80 space-y-2 overflow-auto">
            {displayedIssues.slice(0, 40).map((issue, index) => <button key={`${issue.code}-${issue.date}-${issue.process_id}-${index}`} onClick={() => void openIssue(issue)} className={`block w-full rounded-xl border p-3 text-left ${issue.severity === "ERROR" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"}`}>
              <span className="text-xs font-bold">{issue.code}</span> <span className="text-xs text-slate-500">{issue.date} {issue.process_id ?? ""}</span>
              <p className="mt-1 text-sm">{issue.message}</p>
            </button>)}
            {!visibleIssues.length && <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">No issues in this filter. The validator found nothing to flag.</p>}
            {visibleIssues.length > 0 && !displayedIssues.length && !warnings.some((issue) => issue.code === "LOW_SLACK" && !showLowSlack) && <p className="rounded-xl bg-canvas p-4 text-sm text-slate-600">No issues match the selected warning type.</p>}
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-950/10 bg-white p-4 text-sm">
          <h3 className="font-semibold">Why and resolutions</h3>
          {!activeIssue && <p className="mt-3 text-slate-500">Select an issue to see why it exists and the ranked backups.</p>}
          {activeIssue && <>
            <p className="mt-3 font-medium">{activeIssue.code} · {activeIssue.date}</p>
            <p className="mt-2">{activeIssue.why}</p>
            <ul className="mt-2 list-disc pl-5 text-slate-600">{activeIssue.suggestions.map((suggestion) => <li key={suggestion}>{suggestion}</li>)}</ul>
            <button className="mt-3 text-xs underline" onClick={async () => {
              const response = await fetch("/api/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(activeIssue) });
              const data = await response.json() as { explanation?: string };
              setExplain(data.explanation ?? activeIssue.why);
            }}>Explain this conflict</button>
            {explain && <p className="mt-2 rounded-lg bg-canvas p-3 text-slate-700">{explain}</p>}
            <div className="mt-4 space-y-2">
              {candidates.slice(0, 4).map((candidate) => <article key={candidate.employee_id} className="rounded-xl border border-emerald-950/10 p-3">
                <p className="font-medium">{candidate.employee_name} · {candidate.action} · score {candidate.score}</p>
                <p className="mt-1 text-slate-600">{candidate.reasons.slice(0, 2).join(" ")} {candidate.costs_comp_off ? "Cost: 1 comp-off." : "No comp-off cost."}</p>
                {canManageRoster && <button className="mt-2 rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white" onClick={() => void roster.applyCandidate(activeIssue, candidate)}>Apply and revalidate</button>}
              </article>)}
              {!candidates.length && <p className="text-slate-500">No ranked candidate for this issue.</p>}
            </div>
          </>}
        </div>
      </section>

      {showGenerate && <div className="fixed inset-0 z-40 grid place-items-center bg-ink/40 p-4">
        <div className="w-full max-w-lg rounded-2xl bg-white p-5">
          <h3 className="text-lg font-semibold">Generate {roster.month}</h3>
          <div className="mt-4 flex gap-2">
            <button className={`rounded-full px-3 py-1.5 text-sm ${weights === "fairness" ? "bg-ink text-white" : "bg-canvas"}`} onClick={() => setWeights("fairness")}>Fairness first</button>
            <button className={`rounded-full px-3 py-1.5 text-sm ${weights === "preference" ? "bg-ink text-white" : "bg-canvas"}`} onClick={() => setWeights("preference")}>Preference first</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white" onClick={() => { void roster.generate(weights === "fairness" ? { preference: 0.5, fairness: 2 } : { preference: 2, fairness: 0.5 }); setShowGenerate(false); }}>Generate</button>
            <button className="rounded-lg border px-4 py-2 text-sm" onClick={() => void roster.comparePlans()}>Compare two plans</button>
            <button className="rounded-lg border px-4 py-2 text-sm" onClick={() => setShowGenerate(false)}>Close</button>
          </div>
          {roster.comparison && <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            {(["fairness_first", "preference_first"] as const).map((key) => <article key={key} className="rounded-xl bg-canvas p-3">
              <p className="font-semibold">{key === "fairness_first" ? "Fairness first" : "Preference first"}{roster.comparison?.winner === key.toUpperCase() ? " · winner" : ""}</p>
              <p>Errors {roster.comparison?.[key].metrics.error_count} · fairness {roster.comparison?.[key].metrics.fairness_score} · preferences {roster.comparison?.[key].metrics.preference_satisfaction_pct}%</p>
              <button className="mt-2 underline" onClick={() => roster.usePlan(key)}>Use this plan</button>
            </article>)}
          </div>}
        </div>
      </div>}
    </div>
  );
}
