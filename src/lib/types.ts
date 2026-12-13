export type EntryStatus = "WORK" | "WEEKLY_OFF" | "HOLIDAY" | "LEAVE" | "COMPOFF";
export type RosterStatus = "DRAFT" | "PENDING_APPROVAL" | "PUBLISHED" | "ARCHIVED";
export type AppRole = "OPS_MANAGER" | "POD_LEAD" | "EMPLOYEE";

export type Entry = {
  employee_id: string;
  date: string;
  status: EntryStatus;
  locked: boolean;
  source: "GENERATED" | "MANUAL" | "RESOLUTION";
};

export type RosterCellDiff = {
  employee_id: string;
  date: string;
  before: EntryStatus | null;
  after: EntryStatus | null;
  kind: "ADDED" | "CHANGED" | "REMOVED";
};

export type Issue = {
  code: string;
  severity: "ERROR" | "WARNING";
  date: string;
  message: string;
  why: string;
  suggestions: string[];
  employee_id?: string | null;
  brand_id?: string | null;
  process_id?: string | null;
};

export type Metrics = {
  coverage_pct: number;
  error_count: number;
  warning_count: number;
  fairness_score: number;
  preference_satisfaction_pct: number;
  weekly_off_counts: Record<string, number>;
  sunday_duty_counts: Record<string, number>;
  holiday_duty_counts: Record<string, number>;
  comp_offs_owed: number;
  preferred_offs_honored?: number;
  preference_opportunities?: number;
  preference_outcomes?: PreferenceOutcome[];
  sunday_holiday_duty_counts?: Record<string, number>;
  fairness_eligible_employee_ids?: string[];
};

export type PreferenceOutcome = {
  employee_id: string;
  employee_name: string;
  week_start: string;
  preferred_weekdays: number[];
  preferred_dates: string[];
  opportunity: boolean;
  honored: boolean;
  reason: string;
};

export type CoverageCell = {
  process_id: string;
  date: string;
  required_staff: number;
  working_staff: number;
  working_employee_ids: string[];
};

export type Employee = {
  id: string;
  name: string;
  email?: string;
  pod_id: string | null;
  active: boolean;
  max_consecutive_days: number;
  weekly_offs_per_week: number;
};

export type Process = {
  id: string;
  brand_id: string;
  name: string;
  calendar_type: "ALL_365" | "DAILY_EXCEPT_HOLIDAYS" | "SUNDAYS_AND_HOLIDAYS_OFF";
  active: boolean;
};

export type Assignment = {
  employee_id: string;
  process_id: string;
  role: "PRIMARY" | "BACKUP";
  allocation_pct: number;
};

export type CoverageRule = {
  process_id: string;
  min_staff: number;
  weekday: number | null;
  date_from: string | null;
  date_to: string | null;
  priority: number;
};

export type Holiday = { date: string; name: string; scope: "GLOBAL" | "BRAND"; brand_id: string | null };
export type Leave = { employee_id: string; date_from: string; date_to: string; type: "PLANNED" | "COMPOFF" | "SICK"; status: "PENDING" | "APPROVED" | "REJECTED" };
export type Preference = { employee_id: string; preferred_off_weekdays: number[]; avoid_weekdays: number[] };

export type EngineConfig = {
  month: string;
  employees: Employee[];
  processes: Process[];
  assignments: Assignment[];
  coverage_rules: CoverageRule[];
  holidays: Holiday[];
  leaves: Leave[];
  preferences: Preference[];
};

export type Brand = { id: string; name: string };
export type Pod = { id: string; name: string; lead_employee_id: string };
export type Candidate = {
  employee_id: string;
  employee_name: string;
  score: number;
  reasons: string[];
  costs_comp_off: boolean;
  action: string;
};

export type Notice = {
  id: string;
  user_role: string;
  recipient_employee_id: string | null;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  created_at: string;
};

export type DemoGap = {
  employee_id: string;
  employee_name: string;
  brand_id: string;
  brand_name: string;
  process_id: string;
  process_name: string;
  date: string;
  note: string;
};

export type ChangeLogItem = { id: string; actor: string; actorEmail?: string; actorMethod?: "GOOGLE" | "PASSWORD"; action: string; detail: string; at: string };
export type VersionSnapshot = {
  version: number;
  status: RosterStatus;
  month?: string;
  config?: EngineConfig;
  demo_gap?: DemoGap;
  entries: Entry[];
  metrics: Metrics;
  savedAt: string;
};

export type DemoScenarioBaseline = {
  config: EngineConfig;
  entries: Entry[];
  issues: Issue[];
  metrics: Metrics;
  version: number;
  status: RosterStatus;
  decisions: PodDecision[];
  versions: VersionSnapshot[];
};

export type PodDecision = { pod_id: string; status: "PENDING" | "APPROVED" | "REJECTED"; comment: string };
export type PlanComparison = {
  winner: string;
  fairness_first: { entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics };
  preference_first: { entries: Entry[]; unresolved_issues: Issue[]; metrics: Metrics };
};

export type DemoPayload = {
  month: string;
  brands: Brand[];
  pods: Pod[];
  config: EngineConfig;
  demo_gap: DemoGap;
  generated: { entries: Entry[]; issues: Issue[]; metrics: Metrics; trace: string[] };
};

export type WorkspaceSnapshot = Pick<DemoPayload, "month" | "brands" | "pods" | "config" | "demo_gap"> & {
  entries: Entry[];
  issues: Issue[];
  metrics: Metrics;
  trace: string[];
  version: number;
  status: RosterStatus;
  versions: VersionSnapshot[];
  changelog: ChangeLogItem[];
  notices: Notice[];
  decisions: PodDecision[];
  demo_scenario_baseline?: DemoScenarioBaseline;
};

export type PersistenceStatus = "CONNECTING" | "SAVED" | "DEMO_ONLY" | "SAVING" | "ERROR";
