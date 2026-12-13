import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { isOwnerEmail, workspaceIdFor } from "@/lib/workspace-access";
import { writeSandboxSnapshot } from "@/lib/sandbox-snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const authRequired = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function projectWorkspace(value: unknown, role: string, employeeId: string) {
  if (!isRecord(value)) return value;
  const state = value;
  const configValue = state.config;
  if (!isRecord(configValue)) return value;
  const config = configValue;
  const allEmployees: Record<string, unknown>[] = Array.isArray(config.employees) ? config.employees.filter((employee): employee is Record<string, unknown> => isRecord(employee)) : [];
  const allPods: Record<string, unknown>[] = Array.isArray(state.pods) ? state.pods.filter((pod): pod is Record<string, unknown> => isRecord(pod)) : [];
  const leadPod = role === "POD_LEAD" ? allPods.find((pod) => pod.lead_employee_id === employeeId) : undefined;
  const visibleEmployees = allEmployees
    .filter((employee) => employee.id === employeeId || (leadPod && employee.pod_id === leadPod.id))
    .map((employee) => Object.fromEntries(Object.entries(employee).filter(([key]) => key !== "email")));
  const visibleIds = new Set(visibleEmployees.map((employee) => String(employee.id)));
  const visiblePods = role === "POD_LEAD" ? allPods.filter((pod) => pod.id === leadPod?.id) : [];
  const visibleEntries = (rows: unknown) => Array.isArray(rows) ? rows.filter((entry) => isRecord(entry) && visibleIds.has(String(entry.employee_id))) : [];
  const visibleMetrics = (metrics: unknown) => {
    if (!isRecord(metrics)) return metrics;
    const copy = { ...metrics };
    for (const key of ["weekly_off_counts", "sunday_duty_counts", "holiday_duty_counts", "sunday_holiday_duty_counts"]) {
      if (isRecord(copy[key])) copy[key] = Object.fromEntries(Object.entries(copy[key]).filter(([id]) => visibleIds.has(id)));
    }
    if (Array.isArray(copy.fairness_eligible_employee_ids)) {
      copy.fairness_eligible_employee_ids = copy.fairness_eligible_employee_ids.filter((id) => visibleIds.has(String(id)));
    }
    if (Array.isArray(copy.preference_outcomes)) {
      const preferenceOutcomes = copy.preference_outcomes.filter((outcome) =>
        isRecord(outcome) && visibleIds.has(String(outcome.employee_id))
      );
      copy.preference_outcomes = preferenceOutcomes;
      const outcomes = preferenceOutcomes.filter(isRecord);
      const eligible = outcomes.filter((outcome) => outcome.opportunity === true);
      const honored = eligible.filter((outcome) => outcome.honored === true).length;
      copy.preferred_offs_honored = honored;
      copy.preference_opportunities = eligible.length;
      copy.preference_satisfaction_pct = eligible.length ? Math.round((honored * 100) / eligible.length) : 100;
    }
    return copy;
  };
  const visibleIssues = Array.isArray(state.issues) ? state.issues.filter((issue) => isRecord(issue)
    && (typeof issue.employee_id !== "string" || visibleIds.has(issue.employee_id))) : [];
  const fallbackEmployee = visibleEmployees.find((employee) => employee.id === employeeId);
  const month = typeof state.month === "string" ? state.month : "2027-01";
  const demoGap = isRecord(state.demo_gap) && visibleIds.has(String(state.demo_gap.employee_id))
    ? state.demo_gap
    : { employee_id: employeeId, employee_name: String(fallbackEmployee?.name ?? "Your roster"), brand_id: "", brand_name: "", process_id: "", process_name: "", date: `${month}-01`, note: "Review the roster assigned to your account." };
  const versions = Array.isArray(state.versions) ? state.versions.filter((version): version is Record<string, unknown> => isRecord(version)).map((version) => ({
    ...version,
    entries: visibleEntries(version.entries),
    metrics: visibleMetrics(version.metrics)
  })) : [];
  return {
    ...state,
    pods: visiblePods,
    config: {
      ...config,
      employees: visibleEmployees,
      assignments: Array.isArray(config.assignments) ? config.assignments.filter((item) => isRecord(item) && visibleIds.has(String(item.employee_id))) : [],
      leaves: Array.isArray(config.leaves) ? config.leaves.filter((item) => isRecord(item) && visibleIds.has(String(item.employee_id))) : [],
      preferences: Array.isArray(config.preferences) ? config.preferences.filter((item) => isRecord(item) && visibleIds.has(String(item.employee_id))) : []
    },
    demo_gap: demoGap,
    entries: visibleEntries(state.entries),
    issues: visibleIssues,
    metrics: visibleMetrics(state.metrics),
    trace: [],
    versions,
    changelog: [],
    notices: Array.isArray(state.notices) ? state.notices.filter((notice) => isRecord(notice) && notice.recipient_employee_id === employeeId) : [],
    decisions: Array.isArray(state.decisions) ? state.decisions.filter((decision) => isRecord(decision) && visiblePods.some((pod) => pod.id === decision.pod_id)) : []
  };
}

export async function GET() {
  const session = authRequired ? await auth() : null;
  if (authRequired && !session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  if (authRequired && session?.user.role !== "OPS_MANAGER" && !session?.user.employeeId) {
    return NextResponse.json({ error: "This account is not linked to a roster employee." }, { status: 403 });
  }
  try {
    const workspaceId = authRequired ? workspaceIdFor(session?.user) : "default";
    let saved = await prisma.rosterWorkspaceState.findUnique({ where: { workspaceId } });
    if (!saved && workspaceId !== "default") {
      const baseline = await prisma.rosterWorkspaceState.findUnique({ where: { workspaceId: "default" } });
      if (!baseline) return NextResponse.json({ error: "Roster workspace is not initialized. Run the database seed once." }, { status: 503 });
      try {
        saved = await prisma.rosterWorkspaceState.create({ data: { workspaceId, state: baseline.state as Prisma.InputJsonValue, revision: 1 } });
      } catch {
        // A concurrent first read may have created this user's sandbox.
        saved = await prisma.rosterWorkspaceState.findUnique({ where: { workspaceId } });
      }
    }
    if (!saved && authRequired) return NextResponse.json({ error: "Roster workspace is not initialized. Run the database seed once." }, { status: 503 });
    if (!saved) return new NextResponse(null, { status: 204 });
    let sourceState: unknown = saved.state;
    if (authRequired && session?.user && isRecord(sourceState) && isRecord(sourceState.config)) {
      const userId = session.user.id;
      const isSharedWorkspace = workspaceId === "default";
      const [readRows, dbLeaves, dbNotices, approvals] = await Promise.all([
        prisma.notificationRead.findMany({ where: { userId }, select: { noticeId: true } }),
        isSharedWorkspace
          ? prisma.leave.findMany({ select: { employeeId: true, dateFrom: true, dateTo: true, type: true, status: true } })
          : Promise.resolve([]),
        isSharedWorkspace
          ? prisma.notification.findMany({
              where: session.user.role === "OPS_MANAGER"
                ? { userRole: "OPS_MANAGER" }
                : { recipientEmployeeId: session.user.employeeId ?? undefined },
              orderBy: { createdAt: "desc" }, take: 200
            })
          : Promise.resolve([]),
        isSharedWorkspace
          ? prisma.rosterApproval.findMany({ where: { month: String(sourceState.month ?? "2027-01"), version: Number(sourceState.version ?? 1) }, orderBy: { at: "desc" } })
          : Promise.resolve([])
      ]);
      const readIds = new Set(readRows.map((row) => row.noticeId));
      const sourceConfig = sourceState.config;
      const serializedLeaves = Array.isArray(sourceConfig.leaves) ? sourceConfig.leaves.filter(isRecord) : [];
      const asDateText = (value: Date) => value.toISOString().slice(0, 10);
      const leaveKey = (item: Record<string, unknown>) => `${item.employee_id}|${item.date_from}|${item.date_to}|${item.type}`;
      const mergedLeaves = new Map(serializedLeaves.map((item) => [leaveKey(item), item]));
      for (const leave of dbLeaves) {
        const record = { employee_id: leave.employeeId, date_from: asDateText(leave.dateFrom), date_to: asDateText(leave.dateTo), type: leave.type, status: leave.status };
        mergedLeaves.set(leaveKey(record), record);
      }
      const existingNotices: Record<string, unknown>[] = Array.isArray(sourceState.notices)
        ? sourceState.notices.filter(isRecord).map((notice) => ({ ...notice, read: readIds.has(String(notice.id)) }))
        : [];
      const noticeById = new Map<string, Record<string, unknown>>(existingNotices.map((notice) => [String(notice.id), notice]));
      for (const notice of dbNotices) {
        noticeById.set(notice.id, {
          id: notice.id, user_role: notice.userRole, recipient_employee_id: notice.recipientEmployeeId,
          type: notice.type, title: notice.title, body: notice.body, link: notice.link,
          read: readIds.has(notice.id), created_at: notice.createdAt.toISOString()
        });
      }
      const oldAudit = Array.isArray(sourceState.changelog) ? sourceState.changelog.filter(isRecord) : [];
      const latestSubmissionAt = oldAudit
        .filter((item) => item.action === "submit" && typeof item.at === "string")
        .map((item) => Date.parse(String(item.at)))
        .filter(Number.isFinite)
        .reduce((latest, at) => Math.max(latest, at), 0);
      const currentCycleApprovals = approvals.filter((approval) => approval.at.getTime() > latestSubmissionAt);
      const currentApprovalByPod = new Map<string, (typeof currentCycleApprovals)[number]>();
      for (const approval of currentCycleApprovals) {
        if (!currentApprovalByPod.has(approval.podId)) currentApprovalByPod.set(approval.podId, approval);
      }
      let decisions = Array.isArray(sourceState.decisions) ? sourceState.decisions.filter(isRecord) : [];
      decisions = decisions.map((decision) => {
        const approval = currentApprovalByPod.get(String(decision.pod_id));
        return approval ? { ...decision, status: approval.decision, comment: approval.comment } : decision;
      });
      const approvalAudit = approvals.map((approval) => ({
        id: `approval-${approval.id}`, actor: approval.actorEmail, actorEmail: approval.actorEmail, actorMethod: approval.actorMethod,
        action: "pod-review", detail: `${approval.podId} ${approval.decision.toLowerCase()}. ${approval.comment}`,
        at: approval.at.toISOString()
      }));
      const rejected = [...currentApprovalByPod.values()].some((approval) => approval.decision === "REJECTED");
      const auditById = new Map(oldAudit.map((entry) => [String(entry.id ?? ""), entry]));
      for (const entry of approvalAudit) auditById.set(String(entry.id), entry);
      sourceState = {
        ...sourceState,
        status: sourceState.status === "PENDING_APPROVAL" && rejected ? "DRAFT" : sourceState.status,
        config: { ...sourceConfig, leaves: [...mergedLeaves.values()] },
        decisions,
        changelog: [...auditById.values()].sort((left, right) => String(right.at).localeCompare(String(left.at))),
        notices: [...noticeById.values()]
      };
    }
    const state = authRequired && session?.user.role !== "OPS_MANAGER"
      ? projectWorkspace(sourceState, session?.user.role ?? "EMPLOYEE", session?.user.employeeId ?? "")
      : sourceState;
    return NextResponse.json({ state, revision: saved.revision, updatedAt: saved.updatedAt.toISOString(), sandboxMode: workspaceId !== "default", isOwner: isOwnerEmail(session?.user.email) });
  } catch {
    return NextResponse.json({ error: "RosterIQ database is unavailable. Check DATABASE_URL and apply the Prisma migration." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  let session: Session | null = null;
  if (authRequired) {
    session = await auth();
    if (!session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
    if (session.user.role !== "OPS_MANAGER") return NextResponse.json({ error: "Only the ops manager can change the roster workspace." }, { status: 403 });
  }
  const workspaceId = authRequired ? workspaceIdFor(session?.user) : "default";
  const sandboxMode = workspaceId !== "default";
  try {
    const raw = await request.text();
    if (raw.length > 5_000_000) return NextResponse.json({ error: "Workspace state exceeds the 5 MB limit." }, { status: 413 });
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !("state" in parsed) || !("expectedRevision" in parsed)
      || !(parsed.expectedRevision === null || (typeof parsed.expectedRevision === "number" && Number.isInteger(parsed.expectedRevision) && parsed.expectedRevision >= 0))) {
      return NextResponse.json({ error: "Expected a workspace state and its database revision." }, { status: 400 });
    }
    const state = parsed.state;
    const expectedRevision = parsed.expectedRevision as number | null;
    if (!isRecord(state) || !isRecord(state.config) || !Array.isArray(state.config.employees) || !Array.isArray(state.pods) || !Array.isArray(state.entries) || !Array.isArray(state.brands)) {
      return NextResponse.json({ error: "Workspace state is missing required roster data." }, { status: 400 });
    }
    const employees = state.config.employees.filter(isRecord);
    const pods = state.pods.filter(isRecord);
    for (const employee of employees) {
      if (typeof employee.id !== "string" || typeof employee.name !== "string") return NextResponse.json({ error: "Every employee needs an ID and name." }, { status: 400 });
      if (typeof employee.email === "string" && employee.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employee.email.trim())) {
        return NextResponse.json({ error: "Employee sign-in emails must be valid addresses." }, { status: 400 });
      }
    }
    const saved = await prisma.$transaction(async (tx) => {
      const current = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId } });
      if ((!current && expectedRevision !== null) || (current && current.revision !== expectedRevision)) throw new Error("REVISION_CONFLICT");

      if (sandboxMode) {
        return writeSandboxSnapshot(current, expectedRevision, async (action, nextRevision) => {
          if (action === "create") return tx.rosterWorkspaceState.create({ data: { workspaceId, state: state as Prisma.InputJsonValue, revision: nextRevision } });
          const changed = await tx.rosterWorkspaceState.updateMany({
            where: { workspaceId, revision: expectedRevision! },
            data: { state: state as Prisma.InputJsonValue, revision: nextRevision }
          });
          if (changed.count !== 1) throw new Error("REVISION_CONFLICT");
          return tx.rosterWorkspaceState.findUniqueOrThrow({ where: { workspaceId } });
        });
      }

      const podIds = new Set<string>();
      const validPods = pods.filter((pod): pod is Record<string, unknown> & { id: string; name: string } =>
        typeof pod.id === "string" && typeof pod.name === "string");
      const currentPods = await tx.pod.findMany({ select: { id: true, name: true, leadEmployeeId: true } });
      const currentPodsById = new Map(currentPods.map((pod) => [pod.id, pod]));
      const podsToCreate: Array<{ id: string; name: string }> = [];
      for (const pod of pods) {
        if (typeof pod.id !== "string" || typeof pod.name !== "string") continue;
        podIds.add(pod.id);
        const existing = currentPodsById.get(pod.id);
        if (!existing) podsToCreate.push({ id: pod.id, name: pod.name });
        else if (existing.name !== pod.name) {
          await tx.pod.update({ where: { id: pod.id }, data: { name: pod.name } });
        }
      }
      if (podsToCreate.length) await tx.pod.createMany({ data: podsToCreate });

      const employeeIds = new Set<string>();
      const currentEmployees = await tx.employee.findMany({
        select: { id: true, name: true, email: true, podId: true, isPodLead: true, active: true, maxConsecutiveDays: true, weeklyOffsPerWeek: true }
      });
      const currentEmployeesById = new Map(currentEmployees.map((employee) => [employee.id, employee]));
      const employeesToCreate: Array<{
        id: string; name: string; email: string; podId: string | null; isPodLead: boolean;
        active: boolean; maxConsecutiveDays: number; weeklyOffsPerWeek: number;
      }> = [];
      const employeesToUpdate: Array<{
        id: string; name: string; email: string; podId: string | null; isPodLead: boolean;
        active: boolean; maxConsecutiveDays: number; weeklyOffsPerWeek: number;
      }> = [];
      for (const employee of employees) {
        const id = String(employee.id);
        employeeIds.add(id);
        const email = typeof employee.email === "string" && employee.email.trim() ? employee.email.trim().toLowerCase() : `${id}@unlinked.rosteriq.local`;
        const requestedPod = typeof employee.pod_id === "string" && podIds.has(employee.pod_id) ? employee.pod_id : null;
        const lead = pods.some((pod) => pod.lead_employee_id === id);
        const active = typeof employee.active === "boolean" ? employee.active : true;
        const maxConsecutiveDays = typeof employee.max_consecutive_days === "number" ? employee.max_consecutive_days : 6;
        const weeklyOffsPerWeek = typeof employee.weekly_offs_per_week === "number" ? employee.weekly_offs_per_week : 1;
        const desired = { id, name: String(employee.name), email, podId: requestedPod, isPodLead: lead, active, maxConsecutiveDays, weeklyOffsPerWeek };
        const existing = currentEmployeesById.get(id);
        if (!existing) employeesToCreate.push(desired);
        else if (existing.name !== desired.name || existing.email !== desired.email || existing.podId !== desired.podId
          || existing.isPodLead !== desired.isPodLead || existing.active !== desired.active
          || existing.maxConsecutiveDays !== desired.maxConsecutiveDays || existing.weeklyOffsPerWeek !== desired.weeklyOffsPerWeek) {
          employeesToUpdate.push(desired);
        }
      }
      if (employeesToCreate.length) await tx.employee.createMany({ data: employeesToCreate });
      for (const employee of employeesToUpdate) {
        const { id, ...data } = employee;
        await tx.employee.update({ where: { id }, data });
      }

      for (const pod of validPods) {
        const leadEmployeeId = typeof pod.lead_employee_id === "string" && employeeIds.has(pod.lead_employee_id) ? pod.lead_employee_id : null;
        if (currentPodsById.get(pod.id)?.leadEmployeeId !== leadEmployeeId) {
          await tx.pod.update({ where: { id: pod.id }, data: { leadEmployeeId } });
        }
      }
      const obsoleteEmployeeIds = currentEmployees.filter((employee) => !employeeIds.has(employee.id)).map((employee) => employee.id);
      if (obsoleteEmployeeIds.length) await tx.employee.deleteMany({ where: { id: { in: obsoleteEmployeeIds } } });
      const obsoletePodIds = currentPods.filter((pod) => !podIds.has(pod.id)).map((pod) => pod.id);
      if (obsoletePodIds.length) await tx.pod.deleteMany({ where: { id: { in: obsoletePodIds } } });
      if (!current) {
        return tx.rosterWorkspaceState.create({ data: { workspaceId, state: state as Prisma.InputJsonValue, revision: 1 } });
      }
      const changed = await tx.rosterWorkspaceState.updateMany({
        where: { workspaceId, revision: expectedRevision! },
        data: { state: state as Prisma.InputJsonValue, revision: { increment: 1 } }
      });
      if (changed.count !== 1) throw new Error("REVISION_CONFLICT");
      return tx.rosterWorkspaceState.findUniqueOrThrow({ where: { workspaceId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 15000 });
    return NextResponse.json({ revision: saved.revision, updatedAt: saved.updatedAt.toISOString() });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Workspace state must be valid JSON." }, { status: 400 });
    if (error instanceof Error && (error.message === "REVISION_CONFLICT" || error.message.includes("P2002") || error.message.includes("P2034"))) {
      return NextResponse.json({ error: "The workspace changed in another session. Reload before saving." }, { status: 409 });
    }
    const details = typeof error === "object" && error !== null ? error as { name?: unknown; code?: unknown } : {};
    console.error("[RosterIQ] Workspace save failed", {
      name: typeof details.name === "string" ? details.name : "UnknownError",
      code: typeof details.code === "string" ? details.code : undefined
    });
    return NextResponse.json({ error: "RosterIQ could not save workspace state. Check the database migration and connection." }, { status: 503 });
  }
}
