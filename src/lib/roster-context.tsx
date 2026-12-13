"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { callEngine } from "./engine-client";
import { findDemoGateError, type DemoGateCandidate } from "./demo-gate";
import { workspaceSaveFingerprint } from "./workspace-save";
import { hasSeededConstraints, preferredMonthFromBrowser, savePreferredMonth, shouldSkipWorkspaceSaveForMonthView } from "./demo-range";
import type {
  AppRole, Brand, Candidate, ChangeLogItem, DemoGap, DemoPayload, DemoScenarioBaseline,
  EngineConfig, Entry, EntryStatus, Issue, Leave, Metrics, Notice, PlanComparison, Pod, PodDecision, RosterCellDiff,
  PersistenceStatus, RosterStatus, VersionSnapshot, WorkspaceSnapshot
} from "./types";

type RosterApi = {
  ready: boolean;
  busy: boolean;
  persistenceStatus: PersistenceStatus;
  authEnabled: boolean;
  sandboxMode: boolean;
  isOwner: boolean;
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
  historyEntries: Entry[];
  issues: Issue[];
  lastDiff: RosterCellDiff[];
  metrics: Metrics | null;
  trace: string[];
  demoGap: DemoGap | null;
  demoMode: boolean;
  scenarioApplied: boolean;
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
  setMonth: (month: string) => Promise<void>;
  restoreVersion: (snapshot: VersionSnapshot) => Promise<void>;
  dismissToast: () => void;
  generate: (weights?: { preference: number; fairness: number }) => Promise<void>;
  comparePlans: () => Promise<void>;
  usePlan: (which: "fairness_first" | "preference_first") => void;
  validateEntries: (next: Entry[], nextConfig?: EngineConfig) => Promise<Issue[]>;
  editCell: (employeeId: string, date: string, status: EntryStatus, locked?: boolean) => Promise<void>;
  injectTestError: (candidates: DemoGateCandidate[]) => Promise<boolean>;
  loadCandidates: (issue: Issue) => Promise<Candidate[]>;
  applyCandidate: (issue: Issue, candidate: Candidate) => Promise<void>;
  applyAbsenceScenario: (employeeId: string, date: string) => Promise<void>;
  resetScenario: () => void;
  updateConfig: (recipe: (config: EngineConfig, brands: Brand[]) => { config: EngineConfig; brands: Brand[] }, message: string) => void;
  updatePods: (pods: Pod[]) => void;
  resetWorkspace: (scope: "mine" | "baseline") => Promise<void>;
  regenerateSetup: () => Promise<void>;
  decideLeave: (leave: Leave, decision: "APPROVED" | "REJECTED") => Promise<void>;
  requestLeave: (leave: Leave) => Promise<void>;
  submitForApproval: () => Promise<void>;
  reviewPod: (decision: "APPROVED" | "REJECTED", comment: string) => Promise<void>;
  quickApprovePod: (podId: string) => Promise<void>;
  publish: () => Promise<void>;
  markAllRead: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  visibleNotices: Notice[];
  actor: string;
};

const RosterContext = createContext<RosterApi | null>(null);

function isWorkspaceSnapshot(value: unknown): value is WorkspaceSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<WorkspaceSnapshot>;
  return typeof snapshot.month === "string"
    && typeof snapshot.config === "object" && snapshot.config !== null
    && Array.isArray(snapshot.brands) && Array.isArray(snapshot.pods)
    && Array.isArray(snapshot.entries) && Array.isArray(snapshot.issues)
    && Array.isArray(snapshot.trace) && Array.isArray(snapshot.versions)
    && Array.isArray(snapshot.changelog) && Array.isArray(snapshot.notices)
    && Array.isArray(snapshot.decisions) && typeof snapshot.metrics === "object"
    && typeof snapshot.version === "number" && typeof snapshot.status === "string"
    && typeof snapshot.demo_gap === "object" && snapshot.demo_gap !== null;
}

function stamp(): string {
  return new Date().toISOString();
}

function hasCellChanges(before: Entry[], after: Entry[]): boolean {
  const previous = new Map(before.map((entry) => [`${entry.employee_id}|${entry.date}`, entry.status]));
  const current = new Map(after.map((entry) => [`${entry.employee_id}|${entry.date}`, entry.status]));
  return Array.from(new Set([...previous.keys(), ...current.keys()])).some((key) => previous.get(key) !== current.get(key));
}

function diffRosterEntries(before: Entry[], after: Entry[]): RosterCellDiff[] {
  const previous = new Map(before.map((entry) => [`${entry.employee_id}|${entry.date}`, entry.status]));
  const current = new Map(after.map((entry) => [`${entry.employee_id}|${entry.date}`, entry.status]));
  const diffs: RosterCellDiff[] = [];
  for (const key of Array.from(new Set([...previous.keys(), ...current.keys()])).sort()) {
    const beforeStatus = previous.get(key) ?? null;
    const afterStatus = current.get(key) ?? null;
    if (beforeStatus === afterStatus) continue;
    const separator = key.lastIndexOf("|");
    diffs.push({
      employee_id: key.slice(0, separator),
      date: key.slice(separator + 1),
      before: beforeStatus,
      after: afterStatus,
      kind: beforeStatus === null ? "ADDED" : afterStatus === null ? "REMOVED" : "CHANGED"
    });
  }
  return diffs;
}

function hasLegacyDemoSeedShape(snapshot: WorkspaceSnapshot): boolean {
  if (snapshot.month !== "2027-01" || snapshot.config.month !== "2027-01"
    || snapshot.config.employees.length !== 34 || snapshot.brands.length !== 25
    || snapshot.config.processes.length !== 51 || snapshot.config.preferences.length !== 10) return false;
  const employeeIds = new Set(snapshot.config.employees.map((employee) => employee.id));
  if (!Array.from({ length: 34 }, (_, index) => `e${String(index + 1).padStart(2, "0")}`).every((id) => employeeIds.has(id))) return false;
  return snapshot.config.preferences.every((preference, index) => {
    const suffix = String(index + 1).padStart(2, "0");
    const preferredOff = index % 2 === 0 ? 0 : 6;
    const avoid = index % 2 === 0 ? 1 : 5;
    return preference.employee_id === `e${suffix}`
      && preference.preferred_off_weekdays.length === 1
      && preference.preferred_off_weekdays[0] === preferredOff
      && (preference.avoid_weekdays.length === 0
        || (preference.avoid_weekdays.length === 1 && preference.avoid_weekdays[0] === avoid));
  });
}

function hasLegacyDemoPreferenceConflicts(snapshot: WorkspaceSnapshot): boolean {
  return hasLegacyDemoSeedShape(snapshot) && snapshot.config.preferences.some((preference) => preference.avoid_weekdays.length > 0);
}

function hasLegacyFourFloaterDemo(snapshot: WorkspaceSnapshot): boolean {
  if (!hasLegacyDemoSeedShape(snapshot)) return false;
  const oldFloaterIds = new Set(["e31", "e32", "e33", "e34"]);
  const hasOldBackupAssignments = snapshot.config.assignments.some((assignment) => oldFloaterIds.has(assignment.employee_id) && assignment.role === "BACKUP");
  const hasNewFloaters = snapshot.config.employees.some((employee) => ["e35", "e36", "e37", "e38"].includes(employee.id));
  return hasOldBackupAssignments && !hasNewFloaters;
}

function hasIncompleteFloaterMigration(snapshot: WorkspaceSnapshot): boolean {
  const originalSeed = snapshot.versions.find((version) => version.version === 1)?.config;
  const migrated = snapshot.changelog.some((item) => item.action === "demo-seed-migration" && item.detail.includes("Added four trained floaters"));
  const alreadyRebalanced = snapshot.changelog.some((item) => item.action === "demo-floater-repair");
  if (!migrated || alreadyRebalanced || originalSeed?.employees.length !== 34) return false;
  const originalFloaters = new Set(["e31", "e32", "e33", "e34"]);
  return originalSeed.assignments.some((assignment) => originalFloaters.has(assignment.employee_id) && assignment.role === "BACKUP");
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function previousMonthOf(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const previous = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function RosterProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [persistenceStatus, setPersistenceStatus] = useState<PersistenceStatus>("CONNECTING");
  const [authEnabled, setAuthEnabled] = useState(false);
  const [sandboxMode, setSandboxMode] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [scenarioApplied, setScenarioApplied] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [role, setRole] = useState<AppRole>("OPS_MANAGER");
  const auditIdentity = useRef({ email: "", method: "GOOGLE" as "GOOGLE" | "PASSWORD" });
  const [podId, setPodId] = useState("pod1");
  const [employeeId, setEmployeeId] = useState("e01");
  const [brands, setBrands] = useState<Brand[]>([]);
  const [pods, setPods] = useState<Pod[]>([]);
  const [config, setConfig] = useState<EngineConfig | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [lastDiff, setLastDiff] = useState<RosterCellDiff[]>([]);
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
  const persistenceEnabled = useRef(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const persistenceRevision = useRef<number | null>(null);
  const lastWorkspaceSaveFingerprint = useRef<string | null>(null);
  const skipNextWorkspaceSave = useRef(false);
  const scenarioBaseline = useRef<DemoScenarioBaseline | null>(null);

  const actor = role === "OPS_MANAGER" ? "Ops Manager" : role === "POD_LEAD" ? `Pod lead ${podId}` : employeeId;

  async function pushNotices(event: string, payload: Record<string, unknown>) {
    const result = await callEngine<{ notices: Array<Omit<Notice, "id" | "read" | "created_at">> }>({ op: "notify", event, payload });
    setNotices((current) => [
      ...result.notices.map((notice) => ({ ...notice, id: newId(), read: false, created_at: stamp() })),
      ...current
    ]);
  }

  async function loadSession() {
    const response = await fetch("/api/session", { cache: "no-store" });
    if (response.status === 401) {
      window.location.replace("/login");
      return { enabled: true, authenticated: false };
    }
    if (!response.ok) throw new Error("Could not verify the current user session.");
    const data = await response.json() as { enabled: boolean; authenticated?: boolean; demoMode?: boolean; role?: AppRole; employeeId?: string | null; sandboxMode?: boolean; isOwner?: boolean; email?: string | null; actorMethod?: "GOOGLE" | "PASSWORD" };
    setAuthEnabled(data.enabled);
    setDemoMode(data.demoMode === true);
    setSandboxMode(data.sandboxMode === true);
    setIsOwner(data.isOwner === true);
    const identity = { email: data.email ?? "", method: data.actorMethod === "PASSWORD" ? "PASSWORD" as const : "GOOGLE" as const };
    auditIdentity.current = identity;
    if (data.enabled && data.authenticated) {
      setRole(data.role ?? "EMPLOYEE");
      setEmployeeId(data.employeeId ?? "");
    }
    return data;
  }

  function log(action: string, detail: string) {
    const identity = auditIdentity.current;
    setChangelog((current) => [{ id: newId(), actor: identity.email || actor, actorEmail: identity.email || undefined, actorMethod: identity.method, action, detail, at: stamp() }, ...current]);
  }

  function forkPublished(before: Entry[]) {
    if (status !== "PUBLISHED" || !metrics) return false;
    setVersions((current) => [...current, { version, status, month: config?.month, config: config ?? undefined, demo_gap: demoGap ?? undefined, entries: before, metrics, savedAt: stamp() }]);
    setVersion((current) => current + 1);
    setStatus("DRAFT");
    setDecisions(pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })));
    return true;
  }

  useEffect(() => {
    let cancelled = false;
    async function loadWorkspace() {
      const session = await loadSession();
      let snapshot: WorkspaceSnapshot | null = null;
      try {
        const response = await fetch("/api/workspace-state", { cache: "no-store" });
        if (response.status !== 204 && !response.ok) throw new Error("Database is not available.");
        persistenceEnabled.current = true;
        if (response.status !== 204) {
          const saved = await response.json() as { state?: unknown; revision?: number; sandboxMode?: boolean; isOwner?: boolean };
          if (isWorkspaceSnapshot(saved.state)) snapshot = saved.state;
          if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
          if (typeof saved.sandboxMode === "boolean") setSandboxMode(saved.sandboxMode);
          if (typeof saved.isOwner === "boolean") setIsOwner(saved.isOwner);
        }
      } catch {
        persistenceEnabled.current = false;
        if (!cancelled) setPersistenceStatus(session.enabled ? "ERROR" : "DEMO_ONLY");
        if (session.enabled) {
          if (!cancelled) setError("The authenticated workspace database is unavailable or not initialized. Apply migrations and seed the initial roster.");
          return;
        }
      }
      if (cancelled) return;
      if (snapshot) {
        let migratedDemoPreferences = false;
        let migratedLegacyFloaters = false;
        const legacyDemoPreferences = hasLegacyDemoPreferenceConflicts(snapshot);
        const legacyFourFloaters = hasLegacyFourFloaterDemo(snapshot);
        const incompleteFloaterMigration = hasIncompleteFloaterMigration(snapshot);
        if (session.enabled && session.authenticated && session.role === "OPS_MANAGER" && (legacyDemoPreferences || legacyFourFloaters || incompleteFloaterMigration)) {
          const previous = snapshot;
          let nextConfig: EngineConfig = {
            ...previous.config,
            preferences: legacyDemoPreferences
              ? previous.config.preferences.map((preference) => ({ ...preference, avoid_weekdays: [] }))
              : previous.config.preferences
          };
          try {
            const canonical = await callEngine<DemoPayload>({ op: "demo" });
            if (legacyFourFloaters || incompleteFloaterMigration) {
              const floaterIds = new Set(canonical.config.employees.slice(30, 38).map((employee) => employee.id));
              const existingEmployeeIds = new Set(nextConfig.employees.map((employee) => employee.id));
              const preservedAssignments = nextConfig.assignments.filter((assignment) => !(floaterIds.has(assignment.employee_id) && assignment.role === "BACKUP"));
              const balancedFloaterAssignments = canonical.config.assignments.filter((assignment) => assignment.role === "BACKUP" && floaterIds.has(assignment.employee_id));
              nextConfig = {
                ...nextConfig,
                employees: [...nextConfig.employees, ...canonical.config.employees.filter((employee) => floaterIds.has(employee.id) && !existingEmployeeIds.has(employee.id))],
                assignments: [...preservedAssignments, ...balancedFloaterAssignments]
              };
            }
            const generated = await callEngine<{ entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics; trace: string[] }>({
              op: "generate", config: nextConfig,
              history_entries: previous.versions.find((item) => item.month === previousMonthOf(nextConfig.month))?.entries ?? []
            });
            const migratedAt = stamp();
            snapshot = {
              ...previous,
              config: nextConfig,
              demo_gap: canonical.demo_gap,
              entries: generated.entries,
              issues: generated.unresolved_issues,
              metrics: generated.metrics,
              trace: generated.trace,
              version: previous.version + 1,
              status: "DRAFT",
              versions: [...previous.versions, {
                version: previous.version,
                status: previous.status,
                month: previous.month,
                config: previous.config,
                demo_gap: previous.demo_gap,
                entries: previous.entries,
                metrics: previous.metrics,
                savedAt: migratedAt
              }],
              decisions: previous.pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })),
              changelog: [{
                id: newId(), actor: auditIdentity.current.email || "Ops Manager", actorEmail: auditIdentity.current.email || undefined, actorMethod: auditIdentity.current.method, action: incompleteFloaterMigration ? "demo-floater-repair" : "demo-seed-migration",
                detail: [
                  legacyFourFloaters ? "Added four trained floaters and balanced demo backup assignments to a maximum of two processes per floater per date." : "",
                  incompleteFloaterMigration ? "Rebalanced demo backup assignments across all eight floaters and regenerated coverage." : "",
                  legacyDemoPreferences ? "Removed the demo fixture's conflicting extra avoid-day preferences." : "",
                  "Regenerated the roster as a draft; the previous roster is saved in Versions and audit."
                ].filter(Boolean).join(" "),
                at: migratedAt
              }, ...previous.changelog]
            };
            migratedDemoPreferences = legacyDemoPreferences;
            migratedLegacyFloaters = legacyFourFloaters || incompleteFloaterMigration;
          } catch {
            // Keep the saved roster available if the one-time draft regeneration is temporarily unavailable.
          }
        }
        if (session.enabled && session.authenticated && session.role === "OPS_MANAGER"
          && (!Array.isArray(snapshot.metrics.preference_outcomes)
            || !Array.isArray(snapshot.metrics.fairness_eligible_employee_ids)
            || !snapshot.metrics.sunday_holiday_duty_counts)) {
          try {
            const savedSnapshot = snapshot;
            const previousMonth = previousMonthOf(savedSnapshot.config.month);
            const measured = await callEngine<{ metrics: Metrics }>({
              op: "metrics",
              config: savedSnapshot.config,
              entries: savedSnapshot.entries,
              history_entries: savedSnapshot.versions.find((item) => item.month === previousMonth)?.entries ?? []
            });
            snapshot = { ...savedSnapshot, metrics: measured.metrics };
          } catch {
            // Keep the saved roster usable if metrics refresh is temporarily unavailable.
          }
        }
        const preferredMonth = preferredMonthFromBrowser();
        if (preferredMonth !== snapshot.config.month) {
          const canonical = await callEngine<DemoPayload>({ op: "demo", month: preferredMonth });
          const recurringRules = snapshot.config.coverage_rules.filter((rule) => !rule.date_from && !rule.date_to);
          const monthRules = canonical.config.coverage_rules.filter((rule) => rule.date_from || rule.date_to);
          const nextConfig: EngineConfig = {
            ...snapshot.config,
            month: preferredMonth,
            coverage_rules: [...recurringRules, ...monthRules],
            holidays: canonical.config.holidays,
            leaves: canonical.config.leaves
          };
          const previousMonth = previousMonthOf(preferredMonth);
          const previousSnapshot = [...snapshot.versions].reverse().find((item) => item.month === previousMonth);
          const previousEntries = snapshot.config.month === previousMonth ? snapshot.entries : previousSnapshot?.entries ?? [];
          const firstDay = new Date(`${preferredMonth}-01T00:00:00Z`);
          const historyStart = new Date(firstDay.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
          const historyEntries = previousEntries.filter((entry) => entry.date >= historyStart && entry.date < `${preferredMonth}-01`);
          const generated = await callEngine<{ entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics; trace: string[] }>({
            op: "generate", config: nextConfig, history_entries: historyEntries
          });
          snapshot = {
            ...snapshot,
            month: preferredMonth,
            config: nextConfig,
            entries: generated.entries,
            issues: generated.unresolved_issues,
            metrics: generated.metrics,
            trace: generated.trace,
            demo_gap: canonical.demo_gap
          };
          savePreferredMonth(preferredMonth);
          skipNextWorkspaceSave.current = true;
        }
        setBrands(snapshot.brands);
        setPods(snapshot.pods);
        setConfig(snapshot.config);
        setEntries(snapshot.entries);
        setLastDiff([]);
        setIssues(snapshot.issues);
        setMetrics(snapshot.metrics);
        setTrace(snapshot.trace);
        let currentDemoGap = snapshot.demo_gap;
        try {
          const scenarioOptions = await callEngine<{ scenarios: { single_owner_sunday?: DemoGap } }>({
            op: "scenario_options", config: snapshot.config, entries: snapshot.entries
          });
          if (scenarioOptions.scenarios.single_owner_sunday?.date) currentDemoGap = scenarioOptions.scenarios.single_owner_sunday;
          snapshot = { ...snapshot, demo_gap: currentDemoGap };
        } catch {
          // Keep the saved scenario if the engine cannot refresh the target right now.
        }
        setDemoGap(currentDemoGap);
        setVersion(snapshot.version);
        setStatus(snapshot.status);
        setVersions(snapshot.versions);
        setChangelog(snapshot.changelog);
        setNotices(snapshot.notices);
        setDecisions(snapshot.decisions);
        scenarioBaseline.current = snapshot.demo_scenario_baseline ?? null;
        setScenarioApplied(Boolean(snapshot.demo_scenario_baseline));
        const signedInEmployee = session.enabled && session.authenticated ? session.employeeId ?? "" : currentDemoGap.employee_id;
        setPodId(session.enabled && session.authenticated && session.role === "POD_LEAD"
          ? snapshot.pods.find((pod) => pod.lead_employee_id === signedInEmployee)?.id ?? ""
          : snapshot.pods[0]?.id ?? "pod1");
        setEmployeeId(signedInEmployee);
        setPersistenceStatus("SAVED");
        const loadedSnapshot: WorkspaceSnapshot = {
          month: snapshot.config.month, brands: snapshot.brands, pods: snapshot.pods, config: snapshot.config,
          demo_gap: currentDemoGap, entries: snapshot.entries, issues: snapshot.issues, metrics: snapshot.metrics,
          trace: snapshot.trace, version: snapshot.version, status: snapshot.status, versions: snapshot.versions,
          changelog: snapshot.changelog, notices: snapshot.notices, decisions: snapshot.decisions,
          demo_scenario_baseline: snapshot.demo_scenario_baseline
        };
        lastWorkspaceSaveFingerprint.current = migratedLegacyFloaters || migratedDemoPreferences
          ? null
          : workspaceSaveFingerprint(loadedSnapshot);
        setReady(true);
        if (migratedLegacyFloaters) setToast("Added the four missing demo floaters and regenerated the draft. The previous roster is saved in Versions and audit.");
        else if (migratedDemoPreferences) setToast("Updated the demo preferences and regenerated January 2027. The previous draft is saved in Versions and audit.");
        return;
      }
      if (session.enabled) {
        setPersistenceStatus("ERROR");
        setError("The saved database workspace is missing or invalid. Run the database seed once.");
        return;
      }
      if (persistenceEnabled.current) setPersistenceStatus("SAVING");
      const preferredMonth = preferredMonthFromBrowser();
      const payload = await callEngine<DemoPayload>({ op: "demo", month: preferredMonth });
      if (cancelled) return;
      savePreferredMonth(preferredMonth);
      setBrands(payload.brands);
      setPods(payload.pods);
      setConfig(payload.config);
      setEntries(payload.generated.entries);
      setLastDiff([]);
      setIssues(payload.generated.issues);
      setMetrics(payload.generated.metrics);
      setTrace(payload.generated.trace);
      setDemoGap(payload.demo_gap);
      const signedInEmployee = session.enabled && session.authenticated ? session.employeeId ?? "" : payload.demo_gap.employee_id;
      setPodId(session.enabled && session.authenticated && session.role === "POD_LEAD"
        ? payload.pods.find((pod) => pod.lead_employee_id === signedInEmployee)?.id ?? ""
        : payload.pods[0]?.id ?? "pod1");
      setEmployeeId(signedInEmployee);
      setDecisions(payload.pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })));
      setReady(true);
    }
    loadWorkspace().catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "The Python engine could not load the demo.");
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!ready || !config || !metrics || !persistenceEnabled.current || (authEnabled && role !== "OPS_MANAGER")) return;
    const snapshot: WorkspaceSnapshot = {
      month: config.month, brands, pods, config, demo_gap: demoGap!, entries, issues, metrics, trace,
      version, status, versions, changelog, notices: notices.map((notice) => ({ ...notice, read: false })), decisions,
      demo_scenario_baseline: scenarioBaseline.current ?? undefined
    };
    const fingerprint = workspaceSaveFingerprint(snapshot);
    if (shouldSkipWorkspaceSaveForMonthView(skipNextWorkspaceSave.current)) {
      skipNextWorkspaceSave.current = false;
      lastWorkspaceSaveFingerprint.current = fingerprint;
      return;
    }
    if (lastWorkspaceSaveFingerprint.current === fingerprint) return;
    const previousFingerprint = lastWorkspaceSaveFingerprint.current;
    lastWorkspaceSaveFingerprint.current = fingerprint;
    let cancelled = false;
    const timer = setTimeout(() => {
      setPersistenceStatus("SAVING");
      saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
        const response = await fetch("/api/workspace-state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ state: snapshot, expectedRevision: persistenceRevision.current })
        });
        if (response.status === 409) throw new Error("The workspace changed in another session. Reload to bring in the latest review or leave update.");
        if (!response.ok) throw new Error("Workspace save failed.");
        const saved = await response.json() as { revision?: number };
        if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
        if (!cancelled) setPersistenceStatus("SAVED");
      }).catch((reason: unknown) => {
        if (lastWorkspaceSaveFingerprint.current === fingerprint) lastWorkspaceSaveFingerprint.current = previousFingerprint;
        if (!cancelled) {
          setPersistenceStatus("ERROR");
          setToast(reason instanceof Error ? reason.message : "Workspace save failed.");
        }
      });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [ready, authEnabled, role, brands, pods, config, entries, issues, metrics, trace, demoGap, version, status, versions, changelog, notices, decisions, scenarioApplied]);

  function boundaryHistory(targetMonth: string): Entry[] {
    if (!config) return [];
    const previousMonth = previousMonthOf(targetMonth);
    const source = config.month === previousMonth
      ? entries
      : [...versions].reverse().find((snapshot) => snapshot.month === previousMonth)?.entries ?? [];
    const first = new Date(`${targetMonth}-01T00:00:00Z`);
    const start = new Date(first.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return source.filter((entry) => entry.date >= start && entry.date < `${targetMonth}-01`);
  }

  async function validateEntries(next: Entry[], nextConfig = config!) {
    const result = await callEngine<{ issues: Issue[] }>({
      op: "validate", config: nextConfig, entries: next,
      history_entries: boundaryHistory(nextConfig.month)
    });
    return result.issues;
  }

  async function measureRoster(nextEntries: Entry[], nextConfig = config!) {
    const result = await callEngine<{ metrics: Metrics }>({
      op: "metrics",
      config: nextConfig,
      entries: nextEntries,
      history_entries: boundaryHistory(nextConfig.month)
    });
    return result.metrics;
  }

  async function generate(weights?: { preference: number; fairness: number }) {
    if (!config) return;
    setBusy(true);
    try {
      const result = await callEngine<{ entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics; trace: string[] }>({
        op: "generate",
        config,
        history_entries: boundaryHistory(config.month),
        preference_weight: weights?.preference ?? 1,
        fairness_weight: weights?.fairness ?? 1
      });
      const forked = hasCellChanges(entries, result.entries) && forkPublished(entries);
      setLastDiff(diffRosterEntries(entries, result.entries));
      setEntries(result.entries);
      setIssues(result.unresolved_issues);
      setMetrics(result.metrics);
      setTrace(result.trace);
      if (status !== "PUBLISHED" || forked) setStatus("DRAFT");
      log("generate", `Generated ${config.month}. ${result.metrics.error_count} hard errors.`);
      if (forked) await pushNotices("published_changed", { before: entries, after: result.entries, employees: config.employees, pods });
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

  async function setMonth(nextMonth: string) {
    if (!config || !/^\d{4}-(0[1-9]|1[0-2])$/.test(nextMonth)) {
      setToast("Choose a valid month.");
      return;
    }
    if (nextMonth === config.month) return;
    setBusy(true);
    try {
      const canonical = await callEngine<DemoPayload>({ op: "demo", month: nextMonth });
      const nextConfig: EngineConfig = {
        ...config,
        month: nextMonth,
        coverage_rules: [...config.coverage_rules.filter((rule) => !rule.date_from && !rule.date_to), ...canonical.config.coverage_rules.filter((rule) => rule.date_from || rule.date_to)],
        holidays: canonical.config.holidays,
        leaves: canonical.config.leaves
      };
      const result = await callEngine<{ entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics; trace: string[] }>({
        op: "generate", config: nextConfig, history_entries: boundaryHistory(nextMonth), preference_weight: 1, fairness_weight: 1
      });
      skipNextWorkspaceSave.current = true;
      savePreferredMonth(nextMonth);
      setConfig(nextConfig);
      setEntries(result.entries);
      setLastDiff([]);
      setIssues(result.unresolved_issues);
      setMetrics(result.metrics);
      setTrace(result.trace);
      setDemoGap(canonical.demo_gap);
      setComparison(null);
      setToast(hasSeededConstraints(nextMonth)
        ? `Showing ${nextMonth}. Month selection is a viewer preference; saved roster versions and approvals were not changed.`
        : `Showing ${nextMonth} without seeded holidays or leave. Month selection did not change saved versions, approvals, or audit.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Could not generate the selected month.");
    } finally {
      setBusy(false);
    }
  }

  async function restoreVersion(snapshot: VersionSnapshot) {
    if (!config || !metrics || role !== "OPS_MANAGER") return;
    const restoredConfig = snapshot.config ?? { ...config, month: snapshot.month ?? config.month };
    setBusy(true);
    try {
      const [restoredIssues, restoredMetrics] = await Promise.all([
        validateEntries(snapshot.entries, restoredConfig),
        measureRoster(snapshot.entries, restoredConfig)
      ]);
      if (metrics) {
        setVersions((current) => [...current, { version, status, month: config.month, config, demo_gap: demoGap ?? undefined, entries, metrics, savedAt: stamp() }]);
      }
      setConfig(restoredConfig);
      if (snapshot.demo_gap) setDemoGap(snapshot.demo_gap);
      setLastDiff(snapshot.month === config.month ? diffRosterEntries(entries, snapshot.entries) : []);
      setEntries(snapshot.entries);
      setIssues(restoredIssues);
      setMetrics(restoredMetrics);
      setVersion((current) => current + 1);
      setStatus("DRAFT");
      setDecisions(pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" })));
      setComparison(null);
      log("restore-version", `Restored ${snapshot.month ?? restoredConfig.month} from v${snapshot.version} as a new draft.`);
      setToast(`Restored ${snapshot.month ?? restoredConfig.month} as a new draft.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Could not restore this roster version.");
    } finally {
      setBusy(false);
    }
  }

  async function comparePlans() {
    if (!config) return;
    setBusy(true);
    try {
      const result = await callEngine<PlanComparison>({ op: "compare", config, history_entries: boundaryHistory(config.month) });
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
    const forked = hasCellChanges(entries, plan.entries) && forkPublished(entries);
    setLastDiff(diffRosterEntries(entries, plan.entries));
    setEntries(plan.entries);
    setIssues(plan.unresolved_issues);
    setMetrics(plan.metrics);
    if (status !== "PUBLISHED" || forked) setStatus("DRAFT");
    log("use-plan", `Adopted ${which}.`);
    if (forked) void pushNotices("published_changed", { before: entries, after: plan.entries, employees: config.employees, pods }).catch(() => setToast("The published-roster change notice could not be prepared."));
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
    const after = before.map((entry) => entry.employee_id === targetEmployee && entry.date === date
      ? { ...entry, status: nextStatus, locked: locked ?? entry.locked, source: "MANUAL" as const }
      : entry);
    setBusy(true);
    try {
      const [nextIssues, nextMetrics] = await Promise.all([validateEntries(after), measureRoster(after)]);
      const forked = hasCellChanges(before, after) && forkPublished(before);
      const beforeErrors = issues.filter((issue) => issue.severity === "ERROR").length;
      const afterErrors = nextIssues.filter((issue) => issue.severity === "ERROR").length;
      setLastDiff(diffRosterEntries(before, after));
      setEntries(after);
      setIssues(nextIssues);
      setMetrics(nextMetrics);
      log("edit-cell", `${targetEmployee} ${date}: ${existing?.status ?? "none"} -> ${nextStatus}`);
      if (forked) await pushNotices("published_changed", { before, after, employees: config.employees, pods });
      if (afterErrors > beforeErrors) {
        const owner = config.employees.find((employee) => employee.id === targetEmployee);
        const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id;
        const relatedProcesses = new Set(config.assignments.filter((assignment) => assignment.employee_id === targetEmployee).map((assignment) => assignment.process_id));
        const issue = nextIssues.find((item) => item.severity === "ERROR" && item.date === date
          && (item.employee_id === targetEmployee || Boolean(item.process_id && relatedProcesses.has(item.process_id)))) ?? null;
        await pushNotices("coverage_gap", { pod_lead_id: lead, employee_id: targetEmployee, date, issue, message: `${owner?.name ?? targetEmployee} on ${date} increased hard errors from ${beforeErrors} to ${afterErrors}.` });
      }
      setToast(`Validated ${targetEmployee} on ${date}. Hard errors ${beforeErrors} -> ${afterErrors}.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Validation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function injectTestError(candidates: DemoGateCandidate[]): Promise<boolean> {
    if (role !== "OPS_MANAGER" || !demoMode) {
      setToast("Test-error injection is only available to the Ops Manager when DEMO_MODE is enabled.");
      return false;
    }
    if (status !== "DRAFT") {
      setToast("Inject the demo test error on a draft roster. Restore or create a draft first.");
      return false;
    }
    setBusy(true);
    try {
      const before = entries;
      const result = await findDemoGateError(before, candidates, validateEntries);
      if (!result) {
        setToast("No unlocked at-minimum process-day produced a hard coverage error. The roster was not changed.");
        return false;
      }
      const nextMetrics = await measureRoster(result.entries);
      const forked = hasCellChanges(before, result.entries) && forkPublished(before);
      setEntries(result.entries);
      setLastDiff(diffRosterEntries(before, result.entries));
      setIssues(result.issues);
      setMetrics(nextMetrics);
      if (forked) await pushNotices("published_changed", { before, after: result.entries, employees: config!.employees, pods });
      log("demo-injected-error", `${result.candidate.employeeId} marked temporarily unavailable on ${result.candidate.date}; isolated ${result.blocker.code} added for ${result.candidate.processId}.`);
      setToast(`Demo error injected: ${result.blocker.code} on ${result.candidate.processId}, ${result.candidate.date}. The publish gate remains blocked until revalidated.`);
      return true;
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Could not inject the demo test error.");
      return false;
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
    setBusy(true);
    try {
      const result = await callEngine<{ entries: Entry[]; issues: Issue[] }>({ op: "apply", config, entries: before, issue, candidate });
      const nextMetrics = await measureRoster(result.entries);
      const forked = hasCellChanges(before, result.entries) && forkPublished(before);
      setLastDiff(diffRosterEntries(before, result.entries));
      setEntries(result.entries);
      setIssues(result.issues);
      const errors = result.issues.filter((item) => item.severity === "ERROR").length;
      setMetrics(nextMetrics);
      log("apply-resolution", `${candidate.employee_name} ${candidate.action} on ${issue.date} for ${issue.code}.`);
      if (forked) await pushNotices("published_changed", { before, after: result.entries, employees: config.employees, pods });
      const absentEmployeeId = issue.employee_id ?? config.assignments.find((assignment) => {
        if (assignment.process_id !== issue.process_id || assignment.role !== "PRIMARY") return false;
        const status = before.find((entry) => entry.employee_id === assignment.employee_id && entry.date === issue.date)?.status;
        return status !== undefined && status !== "WORK";
      })?.employee_id;
      await pushNotices("resolution_applied", {
        candidate, issue, absent_employee_id: absentEmployeeId, covering_employee_id: candidate.employee_id,
        costs_comp_off: candidate.costs_comp_off, before, after: result.entries, employees: config.employees, pods
      });
      setToast(`Applied ${candidate.employee_name}. Hard errors now ${errors}.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Could not apply that resolution.");
    } finally {
      setBusy(false);
    }
  }

  async function applyAbsenceScenario(targetEmployeeId: string, day: string) {
    const currentMetrics = metrics;
    if (!config || currentMetrics === null || role !== "OPS_MANAGER") return;
    const target = config.employees.find((employee) => employee.id === targetEmployeeId);
    if (!target) return;
    if (scenarioBaseline.current) {
      setToast("Reset the current demo scenario before applying another one.");
      return;
    }
    const before = entries;
    scenarioBaseline.current = { config, entries, issues, metrics: currentMetrics, version, status, decisions, versions };
    const hasLeave = config.leaves.some((leave) => leave.employee_id === targetEmployeeId && leave.status === "APPROVED" && leave.date_from <= day && leave.date_to >= day);
    const leave: Leave = { employee_id: targetEmployeeId, date_from: day, date_to: day, type: "PLANNED", status: "APPROVED" };
    const nextConfig: EngineConfig = hasLeave ? config : { ...config, leaves: [...config.leaves, leave] };
    const after = before.map((entry) => entry.employee_id === targetEmployeeId && entry.date === day
      ? { ...entry, status: "LEAVE" as const, source: "MANUAL" as const }
      : entry);
    setBusy(true);
    try {
      const [nextIssues, nextMetrics] = await Promise.all([validateEntries(after, nextConfig), measureRoster(after, nextConfig)]);
      const forked = hasCellChanges(before, after) && forkPublished(before);
      setConfig(nextConfig);
      setLastDiff(diffRosterEntries(before, after));
      setEntries(after);
      setIssues(nextIssues);
      const errors = nextIssues.filter((issue) => issue.severity === "ERROR").length;
      setMetrics(nextMetrics);
      setScenarioApplied(true);
      log("what-if", `${target.name} absence on ${day}${forked ? " (published roster copied to draft)" : ""}.`);
      if (forked) await pushNotices("published_changed", { before, after, employees: config.employees, pods });
      setEmployeeId(targetEmployeeId);
      setToast(`Applied ${target.name}'s absence on ${day}; validator reports ${errors} hard error(s).`);
    } catch (reason) {
      const baseline = scenarioBaseline.current;
      if (baseline) {
        setConfig(baseline.config);
        setLastDiff(diffRosterEntries(after, baseline.entries));
        setEntries(baseline.entries);
        setIssues(baseline.issues);
        setMetrics(baseline.metrics);
        setVersion(baseline.version);
        setStatus(baseline.status);
        setDecisions(baseline.decisions);
        setVersions(baseline.versions);
      }
      scenarioBaseline.current = null;
      setScenarioApplied(false);
      setToast(reason instanceof Error ? reason.message : "What-if failed.");
    } finally {
      setBusy(false);
    }
  }

  function resetScenario() {
    if (role !== "OPS_MANAGER" || !demoMode) {
      setToast("Reset is available to the Ops Manager when DEMO_MODE is enabled.");
      return;
    }
    const baseline = scenarioBaseline.current;
    if (!baseline) return;
    setConfig(baseline.config);
    setLastDiff(diffRosterEntries(entries, baseline.entries));
    setEntries(baseline.entries);
    setIssues(baseline.issues);
    setMetrics(baseline.metrics);
    setVersion(baseline.version);
    setStatus(baseline.status);
    setDecisions(baseline.decisions);
    setVersions(baseline.versions);
    scenarioBaseline.current = null;
    setScenarioApplied(false);
    log("what-if-reset", "Restored the roster snapshot from before the demo scenario.");
    setToast("Demo scenario reset to the saved pre-scenario roster.");
  }

  function updateConfig(recipe: (current: EngineConfig, currentBrands: Brand[]) => { config: EngineConfig; brands: Brand[] }, message: string) {
    if (!config) return;
    const next = recipe(config, brands);
    const nextEmployeeIds = new Set(next.config.employees.map((employee) => employee.id));
    if (nextEmployeeIds.size !== config.employees.length) {
      setEntries((current) => current.filter((entry) => nextEmployeeIds.has(entry.employee_id)));
    }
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

  async function resetWorkspace(scope: "mine" | "baseline") {
    try {
      const response = await fetch("/api/workspace-state/reset", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Workspace reset failed.");
      window.location.reload();
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Workspace reset failed.");
    }
  }

  async function requestLeave(leave: Leave) {
    if (!config) return;
    let persistedNotice: Notice | undefined;
    if (authEnabled) {
      const response = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(leave)
      });
      if (!response.ok) {
        setToast("The leave request could not be saved. Check your linked employee account and try again.");
        return;
      }
      const saved = await response.json() as { notice?: Notice; revision?: number };
      persistedNotice = saved.notice;
      if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
    }
    const next = { ...config, leaves: [...config.leaves, leave] };
    setConfig(next);
    const owner = config.employees.find((employee) => employee.id === leave.employee_id);
    const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id ?? "";
    if (authEnabled) {
      if (persistedNotice) setNotices((current) => [persistedNotice!, ...current]);
    } else {
      await pushNotices("leave_requested", { employee_name: owner?.name ?? leave.employee_id, pod_lead_id: lead, leave_type: leave.type, date_from: leave.date_from, date_to: leave.date_to });
    }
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
        history_entries: boundaryHistory(nextConfig.month),
        employee_ids: [leave.employee_id],
        dates: [leave.date_from]
      });
      const nextIssues = await validateEntries(result.entries, nextConfig);
      if (authEnabled) {
        const response = await fetch("/api/leaves", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...leave, decision })
        });
        if (!response.ok) throw new Error("The leave decision could not be saved.");
        const saved = await response.json() as { revision?: number };
        if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
      }
      const forked = hasCellChanges(entries, result.entries) && forkPublished(entries);
      setConfig(nextConfig);
      setLastDiff(diffRosterEntries(entries, result.entries));
      setEntries(result.entries);
      setIssues(nextIssues);
      setMetrics(result.metrics);
      if (status !== "PUBLISHED" || forked) setStatus("DRAFT");
      const owner = config.employees.find((employee) => employee.id === leave.employee_id);
      const lead = pods.find((pod) => pod.id === owner?.pod_id)?.lead_employee_id ?? "";
      await pushNotices("leave_decided", { employee_id: leave.employee_id, pod_lead_id: lead, decision: decision.toLowerCase(), date_from: leave.date_from, date_to: leave.date_to });
      if (forked) await pushNotices("published_changed", { before: entries, after: result.entries, employees: config.employees, pods });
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
    let persistedNotice: Notice | undefined;
    if (authEnabled) {
      const response = await fetch("/api/workspace-state/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, comment })
      });
      if (!response.ok) {
        setToast(response.status === 409 ? "This review is no longer pending. Refresh the workspace." : "Your review could not be saved.");
        return;
      }
      const saved = await response.json() as { notice?: Notice; revision?: number };
      persistedNotice = saved.notice;
      if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
    }
    setDecisions((current) => current.map((item) => item.pod_id === podId ? { ...item, status: decision, comment } : item));
    if (decision === "REJECTED") setStatus("DRAFT");
    if (authEnabled) {
      if (persistedNotice) setNotices((current) => [persistedNotice!, ...current]);
    } else {
      await pushNotices("pod_reviewed", { decision: decision.toLowerCase(), pod_name: pod.name, version, comment });
    }
    log("pod-review", `${pod.name} ${decision}. ${comment}`);
    setToast(`${pod.name} ${decision.toLowerCase()}.`);
  }

  async function quickApprovePod(targetPodId: string) {
    const audit = "approved by Ops Manager (demo override)";
    if (role !== "OPS_MANAGER" || !demoMode) {
      setToast("Quick approval is only available to the Ops Manager when DEMO_MODE is enabled.");
      return;
    }
    if (status !== "PENDING_APPROVAL" || (metrics?.error_count ?? 1) > 0) {
      setToast("Resolve hard errors and submit the roster for approval before using the demo override.");
      return;
    }
    const pod = pods.find((item) => item.id === targetPodId);
    const decision = decisions.find((item) => item.pod_id === targetPodId);
    if (!pod || decision?.status !== "PENDING") {
      setToast("That pod has no pending approval to override.");
      return;
    }
    setBusy(true);
    try {
      if (authEnabled) {
        const response = await fetch("/api/workspace-state/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision: "APPROVED", comment: "", pod_id: targetPodId, demo_override: true })
        });
        if (!response.ok) {
          setToast(response.status === 409 ? "This review is no longer pending. Refresh the workspace." : "The demo approval override could not be saved.");
          return;
        }
        const saved = await response.json() as { notice?: Notice; revision?: number };
        if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
        if (saved.notice) setNotices((current) => [saved.notice!, ...current]);
      } else {
        await pushNotices("pod_reviewed", { decision: "approved", pod_name: pod.name, version, comment: audit });
        log("demo-approval-override", `${audit} for ${pod.name}.`);
      }
      setDecisions((current) => current.map((item) => item.pod_id === targetPodId
        ? { ...item, status: "APPROVED", comment: audit }
        : item));
      setToast(`${pod.name} approved with the audited demo override.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "The demo approval override could not be saved.");
    } finally {
      setBusy(false);
    }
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
    setVersions((current) => [...current, { version, status: "PUBLISHED", month: config.month, config, demo_gap: demoGap ?? undefined, entries, metrics, savedAt: stamp() }]);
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

  async function setReadNoticeIds(ids: string[]) {
    const previous = notices;
    const selectedIds = new Set(ids);
    setNotices((current) => current.map((notice) => selectedIds.has(notice.id) ? { ...notice, read: true } : notice));
    if (authEnabled) {
      try {
        const response = await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
        if (!response.ok) throw new Error("Could not save notification read state.");
        const saved = await response.json() as { revision?: number };
        if (typeof saved.revision === "number") persistenceRevision.current = saved.revision;
      } catch {
        setNotices(previous);
        setToast("Notification read state could not be saved.");
      }
    }
  }

  const value: RosterApi = {
    ready, busy, persistenceStatus, authEnabled, sandboxMode, isOwner, demoMode, scenarioApplied, error, toast, role, podId, employeeId, month: config?.month ?? "", brands, pods, config, entries, historyEntries: config ? boundaryHistory(config.month) : [], issues, lastDiff, metrics, trace, demoGap,
    version, status, versions, changelog, notices, decisions, comparison, setRole, setPodId, setEmployeeId, setMonth, restoreVersion, dismissToast: () => setToast(""),
    generate, comparePlans, usePlan, validateEntries, editCell, injectTestError, loadCandidates, applyCandidate, applyAbsenceScenario, resetScenario, updateConfig, updatePods, regenerateSetup, resetWorkspace,
    decideLeave, requestLeave, submitForApproval, reviewPod, quickApprovePod, publish, visibleNotices, actor,
    markAllRead: () => setReadNoticeIds(visibleNotices.filter((notice) => !notice.read).map((notice) => notice.id)),
    markRead: (id: string) => setReadNoticeIds([id])
  };

  return <RosterContext.Provider value={value}>{children}</RosterContext.Provider>;
}

export function useRoster() {
  const value = useContext(RosterContext);
  if (!value) throw new Error("useRoster must be used inside RosterProvider");
  return value;
}
