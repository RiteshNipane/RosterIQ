"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { callEngine } from "./engine-client";
import type {
  AppRole, Brand, Candidate, ChangeLogItem, DemoGap, DemoPayload,
  EngineConfig, Entry, EntryStatus, Issue, Leave, Metrics, Notice, PlanComparison, Pod, PodDecision,
  RosterStatus, VersionSnapshot
} from "./types";

type RosterApi = {
  ready: boolean;
  busy: boolean;
  error: string;
  toast: string;
  role: AppRole;
  podId: string;
  employeeId: string;
  month: string;
  brands: Brand[];
  pods: Pod[];
  config: EngineConfig | null;
  entries: Entry[];
  issues: Issue[];
  metrics: Metrics | null;
  trace: string[];
  demoGap: DemoGap | null;
  version: number;
  status: RosterStatus;
  versions: VersionSnapshot[];
  changelog: ChangeLogItem[];
  notices: Notice[];
  decisions: PodDecision[];
  comparison: PlanComparison | null;
  setRole: (role: AppRole) => void;
  setPodId: (podId: string) => void;
  setEmployeeId: (employeeId: string) => void;
  dismissToast: () => void;
  generate: (weights?: { preference: number; fairness: number }) => Promise<void>;
  comparePlans: () => Promise<void>;
  usePlan: (which: "fairness_first" | "preference_first") => void;
  validateEntries: (next: Entry[], nextConfig?: EngineConfig) => Promise<Issue[]>;
  editCell: (employeeId: string, date: string, status: EntryStatus, locked?: boolean) => Promise<void>;
  loadCandidates: (issue: Issue) => Promise<Candidate[]>;
  applyCandidate: (issue: Issue, candidate: Candidate) => Promise<void>;
  runWhatIf: () => Promise<void>;
  updateConfig: (recipe: (config: EngineConfig, brands: Brand[]) => { config: EngineConfig; brands: Brand[] }, message: string) => void;
  updatePods: (pods: Pod[]) => void;
  regenerateSetup: () => Promise<void>;
  decideLeave: (leave: Leave, decision: "APPROVED" | "REJECTED") => Promise<void>;
  requestLeave: (leave: Leave) => Promise<void>;
  submitForApproval: () => Promise<void>;
  reviewPod: (decision: "APPROVED" | "REJECTED", comment: string) => Promise<void>;
  publish: () => Promise<void>;
  markAllRead: () => void;
  markRead: (id: string) => void;
  visibleNotices: Notice[];
  actor: string;
};

const RosterContext = createContext<RosterApi | null>(null);

function stamp(): string {
  return new Date().toISOString();
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function RosterProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [role, setRole] = useState<AppRole>("OPS_MANAGER");
  const [podId, setPodId] = useState("pod1");
  const [employeeId, setEmployeeId] = useState("e01");
  const [brands, setBrands] = useState<Brand[]>([]);
  const [pods, setPods] = useState<Pod[]>([]);
  const [config, setConfig] = useState<EngineConfig | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [trace, setTrace] = useState<string[]>([]);
  const [demoGap, setDemoGap] = useState<DemoGap | null>(null);
  const [version, setVersion] = useState(1);
  const [status, setStatus] = useState<RosterStatus>("DRAFT");
  const [versions, setVersions] = useState<VersionSnapshot[]>([]);
  const [changelog, setChangelog] = useState<ChangeLogItem[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [decisions, setDecisions] = useState<PodDecision[]>([]);
  const [comparison, setComparison] = useState<PlanComparison | null>(null);

  const actor = role === "OPS_MANAGER" ? "Ops Manager" : role === "POD_LEAD" ? `Pod lead ${podId}` : employeeId;

  async function pushNotices(event: string, payload: Record<string, unknown>) {
    const result = await callEngine<{ notices: Array<Omit<Notice, "id" | "read" | "created_at">> }>({ op: "notify", event, payload });
    setNotices((current) => [
      ...result.notices.map((notice) => ({ ...notice, id: newId(), read: false, created_at: stamp() })),
      ...current
    ]);
  }

  function log(action: string, detail: string) {
    setChangelog((current) => [{ id: newId(), actor, action, detail, at: stamp() }, ...current]);
  }

  function forkPublished(before: Entry[]) {
    if (status !== "PUBLISHED" || !metrics) return false;
    setVersions((current) => [...current, { version, status, entries: before, metrics, savedAt: stamp() }]);
    setVersion((current) => current + 1);
    setStatus("DRAFT");
    setDecisions(pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })));
    return true;
  }

  useEffect(() => {
    let cancelled = false;
    callEngine<DemoPayload>({ op: "demo" }).then((payload) => {
      if (cancelled) return;
      setBrands(payload.brands);
      setPods(payload.pods);
      setConfig(payload.config);
      setEntries(payload.generated.entries);
      setIssues(payload.generated.issues);
      setMetrics(payload.generated.metrics);
      setTrace(payload.generated.trace);
      setDemoGap(payload.demo_gap);
      setPodId(payload.pods[0]?.id ?? "pod1");
      setEmployeeId(payload.demo_gap.employee_id);
      setDecisions(payload.pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })));
      setReady(true);
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "The Python engine could not load the demo.");
    });
    return () => { cancelled = true; };
  }, []);

  async function validateEntries(next: Entry[], nextConfig = config!) {
    const result = await callEngine<{ issues: Issue[] }>({ op: "validate", config: nextConfig, entries: next });
    return result.issues;
  }

  async function generate(weights?: { preference: number; fairness: number }) {
    if (!config) return;
    setBusy(true);
    try {
      const forked = forkPublished(entries);
      const result = await callEngine<{ entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics; trace: string[] }>({
        op: "generate",
        config,
        preference_weight: weights?.preference ?? 1,
        fairness_weight: weights?.fairness ?? 1
      });
      setEntries(result.entries);
      setIssues(result.unresolved_issues);
      setMetrics(result.metrics);
      setTrace(result.trace);
      setStatus("DRAFT");
      log("generate", `Generated ${config.month}. ${result.metrics.error_count} hard errors.`);
      if (result.metrics.error_count > 0) {
        await pushNotices("roster_generated", { month: config.month, error_count: result.metrics.error_count });
      }
      setToast(forked ? "Published roster was copied to a new draft and regenerated." : `Generated ${config.month}. ${result.metrics.error_count} hard errors.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Generation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function comparePlans() {
    if (!config) return;
    setBusy(true);
    try {
      const result = await callEngine<PlanComparison>({ op: "compare", config });
      setComparison(result);
      setToast(`Plan comparison winner: ${result.winner}.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Comparison failed.");
    } finally {
      setBusy(false);
    }
  }

  function usePlan(which: "fairness_first" | "preference_first") {
    if (!comparison || !config) return;
    const plan = comparison[which];
    forkPublished(entries);
    setEntries(plan.entries);
    setIssues(plan.unresolved_issues);
    setMetrics(plan.metrics);
    setStatus("DRAFT");
    log("use-plan", `Adopted ${which}.`);
    setToast(`Loaded the ${which === "fairness_first" ? "fairness-first" : "preference-first"} plan as a draft.`);
  }

  async function editCell(targetEmployee: string, date: string, nextStatus: EntryStatus, locked?: boolean) {
    if (!config) return;
    const before = entries;
    const existing = before.find((entry) => entry.employee_id === targetEmployee && entry.date === date);
    if (existing?.locked && locked !== false && nextStatus !== existing.status) {
      setToast("That cell is locked. Unlock it before changing the status.");
      return;
    }
    const forked = forkPublished(before);
    const after = before.map((entry) => entry.employee_id === targetEmployee && entry.date === date
      ? { ...entry, status: nextStatus, locked: locked ?? entry.locked, source: "MANUAL" as const }
      : entry);
    setBusy(true);
    try {
      const nextIssues = await validateEntries(after);
      const beforeErrors = issues.filter((issue) => issue.severity === "ERROR").length;
      const afterErrors = nextIssues.filter((issue) => issue.severity === "ERROR").length;
      setEntries(after);
      setIssues(nextIssues);
      if (metrics) setMetrics({ ...metrics, error_count: afterErrors, warning_count: nextIssues.filter((issue) => issue.severity === "WARNING").length });
      log("edit-cell", `${targetEmployee} ${date}: ${existing?.status ?? "none"} -> ${nextStatus}`);
      if (forked) await pushNotices("published_changed", { before, after, employees: config.employees, pods });
      if (afterErrors > beforeErrors) {
        const owner = config.employees.find((employee) => employee.id === targetEmployee);
        const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id;
        await pushNotices("coverage_gap", { pod_lead_id: lead, message: `${owner?.name ?? targetEmployee} on ${date} increased hard errors from ${beforeErrors} to ${afterErrors}.` });
      }
      setToast(`Validated ${targetEmployee} on ${date}. Hard errors ${beforeErrors} -> ${afterErrors}.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Validation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function loadCandidates(issue: Issue) {
    if (!config) return [];
    const result = await callEngine<{ candidates: Candidate[] }>({ op: "resolve", config, entries, issue });
    return result.candidates;
  }

  async function applyCandidate(issue: Issue, candidate: Candidate) {
    if (!config) return;
    const before = entries;
    const forked = forkPublished(before);
    setBusy(true);
    try {
      const result = await callEngine<{ entries: Entry[]; issues: Issue[] }>({ op: "apply", config, entries: before, issue, candidate });
      setEntries(result.entries);
      setIssues(result.issues);
      const errors = result.issues.filter((item) => item.severity === "ERROR").length;
      if (metrics) setMetrics({ ...metrics, error_count: errors, warning_count: result.issues.filter((item) => item.severity === "WARNING").length });
      log("apply-resolution", `${candidate.employee_name} ${candidate.action} on ${issue.date} for ${issue.code}.`);
      if (forked) await pushNotices("published_changed", { before, after: result.entries, employees: config.employees, pods });
      if (candidate.action === "SWAP_WEEKLY_OFF") {
        await pushNotices("weekly_off_swap", { employee_ids: [candidate.employee_id, issue.employee_id].filter(Boolean), message: `${candidate.employee_name} covers ${issue.date}. ${candidate.costs_comp_off ? "Cost: 1 comp-off." : "No comp-off cost."}` });
      }
      setToast(`Applied ${candidate.employee_name}. Hard errors now ${errors}.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Could not apply that resolution.");
    } finally {
      setBusy(false);
    }
  }

  async function runWhatIf() {
    if (!config || !demoGap) return;
    const before = entries;
    const forked = forkPublished(before);
    const leave: Leave = { employee_id: demoGap.employee_id, date_from: demoGap.date, date_to: demoGap.date, type: "PLANNED", status: "APPROVED" };
    const nextConfig: EngineConfig = { ...config, leaves: [...config.leaves, leave] };
    const after = before.map((entry) => entry.employee_id === demoGap.employee_id && entry.date === demoGap.date
      ? { ...entry, status: "LEAVE" as const, source: "MANUAL" as const }
      : entry);
    setBusy(true);
    try {
      const nextIssues = await validateEntries(after, nextConfig);
      setConfig(nextConfig);
      setEntries(after);
      setIssues(nextIssues);
      const errors = nextIssues.filter((issue) => issue.severity === "ERROR").length;
      if (metrics) setMetrics({ ...metrics, error_count: errors, warning_count: nextIssues.filter((issue) => issue.severity === "WARNING").length });
      log("what-if", `${demoGap.employee_name} leave on ${demoGap.date}.`);
      const owner = config.employees.find((employee) => employee.id === demoGap.employee_id);
      const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id;
      await pushNotices("coverage_gap", { pod_lead_id: lead, message: `${demoGap.note} Hard errors: ${errors}.` });
      if (forked) await pushNotices("published_changed", { before, after, employees: config.employees, pods });
      setEmployeeId(demoGap.employee_id);
      setToast(`What-if leave opened ${errors} hard error(s) on ${demoGap.date}.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "What-if failed.");
    } finally {
      setBusy(false);
    }
  }

  function updateConfig(recipe: (current: EngineConfig, currentBrands: Brand[]) => { config: EngineConfig; brands: Brand[] }, message: string) {
    if (!config) return;
    const next = recipe(config, brands);
    setConfig(next.config);
    setBrands(next.brands);
    log("setup", message);
    setToast(`${message} Regenerate to rebuild the draft.`);
  }

  function updatePods(nextPods: Pod[]) {
    setPods(nextPods);
    setDecisions((current) => {
      const existing = new Map(current.map((item) => [item.pod_id, item]));
      return nextPods.map((pod) => existing.get(pod.id) ?? { pod_id: pod.id, status: "PENDING", comment: "" });
    });
    log("setup", `Updated pods (${nextPods.length} total).`);
  }

  async function regenerateSetup() {
    await generate();
  }

  async function requestLeave(leave: Leave) {
    if (!config) return;
    const next = { ...config, leaves: [...config.leaves, leave] };
    setConfig(next);
    const owner = config.employees.find((employee) => employee.id === leave.employee_id);
    const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id ?? "";
    await pushNotices("leave_requested", { employee_name: owner?.name ?? leave.employee_id, pod_lead_id: lead, leave_type: leave.type, date_from: leave.date_from, date_to: leave.date_to });
    log("leave-request", `${leave.employee_id} ${leave.date_from} to ${leave.date_to}`);
    setToast("Leave request sent to the ops manager and pod lead.");
  }

  async function decideLeave(leave: Leave, decision: "APPROVED" | "REJECTED") {
    if (!config) return;
    const nextConfig: EngineConfig = {
      ...config,
      leaves: config.leaves.map((item) => item === leave || (item.employee_id === leave.employee_id && item.date_from === leave.date_from && item.date_to === leave.date_to && item.type === leave.type)
        ? { ...item, status: decision }
        : item)
    };
    setBusy(true);
    try {
      const result = await callEngine<{ entries: Entry[]; metrics: Metrics }>({
        op: "regenerate",
        config: nextConfig,
        entries,
        employee_ids: [leave.employee_id],
        dates: [leave.date_from]
      });
      const nextIssues = await validateEntries(result.entries, nextConfig);
      forkPublished(entries);
      setConfig(nextConfig);
      setEntries(result.entries);
      setIssues(nextIssues);
      setMetrics(result.metrics);
      setStatus("DRAFT");
      const owner = config.employees.find((employee) => employee.id === leave.employee_id);
      const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id ?? "";
      await pushNotices("leave_decided", { employee_id: leave.employee_id, pod_lead_id: lead, decision: decision.toLowerCase(), date_from: leave.date_from, date_to: leave.date_to });
      log("leave-decision", `${leave.employee_id} ${decision}`);
      setToast(`Leave ${decision.toLowerCase()}. Roster revalidated with ${nextIssues.filter((issue) => issue.severity === "ERROR").length} hard errors.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Could not update that leave.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForApproval() {
    if (!config || !metrics) return;
    if (metrics.error_count > 0) {
      setToast("Resolve hard errors before submitting. The validator is still reporting errors.");
      return;
    }
    setStatus("PENDING_APPROVAL");
    setDecisions(pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })));
    await pushNotices("submitted_for_approval", { month: config.month, version, pod_lead_ids: pods.map((pod) => pod.lead_employee_id) });
    log("submit", `Version ${version} submitted.`);
    setToast("Submitted to pod leads.");
  }

  async function reviewPod(decision: "APPROVED" | "REJECTED", comment: string) {
    const pod = pods.find((item) => item.id === podId);
    if (!pod) return;
    setDecisions((current) => current.map((item) => item.pod_id === podId ? { ...item, status: decision, comment } : item));
    if (decision === "REJECTED") setStatus("DRAFT");
    await pushNotices("pod_reviewed", { decision: decision.toLowerCase(), pod_name: pod.name, version, comment });
    log("pod-review", `${pod.name} ${decision}. ${comment}`);
    setToast(`${pod.name} ${decision.toLowerCase()}.`);
  }

  async function publish() {
    if (!config || !metrics) return;
    const gate = await callEngine<{ allowed: boolean; blockers: Issue[] }>({ op: "publish_gate", issues });
    if (!gate.allowed) {
      setToast(`Publish blocked by ${gate.blockers.length} hard error(s). First: ${gate.blockers[0]?.code} on ${gate.blockers[0]?.date}.`);
      return;
    }
    const pending = decisions.filter((item) => item.status !== "APPROVED");
    if (status !== "PENDING_APPROVAL" || pending.length) {
      setToast("Every pod lead must approve this version before it can be published.");
      return;
    }
    setVersions((current) => [...current, { version, status: "PUBLISHED", entries, metrics, savedAt: stamp() }]);
    setStatus("PUBLISHED");
    await pushNotices("published", { month: config.month, employees: config.employees, pods });
    log("publish", `Published version ${version}.`);
    setToast(`Published version ${version}.`);
  }

  const visibleNotices = useMemo(() => {
    const leadId = pods.find((pod) => pod.id === podId)?.lead_employee_id;
    return notices.filter((notice) => {
      if (role === "OPS_MANAGER") return notice.user_role === "OPS_MANAGER";
      if (role === "POD_LEAD") return notice.recipient_employee_id === leadId;
      return notice.recipient_employee_id === employeeId;
    });
  }, [notices, role, pods, podId, employeeId]);

  const value: RosterApi = {
    ready, busy, error, toast, role, podId, employeeId, month: config?.month ?? "", brands, pods, config, entries, issues, metrics, trace, demoGap,
    version, status, versions, changelog, notices, decisions, comparison, setRole, setPodId, setEmployeeId, dismissToast: () => setToast(""),
    generate, comparePlans, usePlan, validateEntries, editCell, loadCandidates, applyCandidate, runWhatIf, updateConfig, updatePods, regenerateSetup,
    decideLeave, requestLeave, submitForApproval, reviewPod, publish, visibleNotices, actor,
    markAllRead: () => setNotices((current) => current.map((notice) => visibleNotices.some((item) => item.id === notice.id) ? { ...notice, read: true } : notice)),
    markRead: (id: string) => setNotices((current) => current.map((notice) => notice.id === id ? { ...notice, read: true } : notice))
  };

  return <RosterContext.Provider value={value}>{children}</RosterContext.Provider>;
}

export function useRoster() {
  const value = useContext(RosterContext);
  if (!value) throw new Error("useRoster must be used inside RosterProvider");
  return value;
}
