import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { canUseDemoApproval } from "@/lib/demo-approval";
import { prisma } from "@/lib/prisma";
import { workspaceIdFor } from "@/lib/workspace-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Review request must be valid JSON." }, { status: 400 });
  }
  if (!isRecord(body) || (body.decision !== "APPROVED" && body.decision !== "REJECTED") || typeof body.comment !== "string" || body.comment.length > 2000) {
    return NextResponse.json({ error: "Provide a valid decision and a comment under 2,000 characters." }, { status: 400 });
  }
  const linkedPodLead = session.user.role === "POD_LEAD" && !!session.user.employeeId;
  const demoOverride = canUseDemoApproval({
    demoMode: process.env.DEMO_MODE === "true",
    role: session.user.role ?? "",
    requested: body.demo_override === true
  });
  if (!linkedPodLead && !demoOverride) {
    return NextResponse.json({ error: "A linked pod lead account is required." }, { status: 403 });
  }
  if (demoOverride && (body.decision !== "APPROVED" || typeof body.pod_id !== "string")) {
    return NextResponse.json({ error: "Demo approval can only approve a specified pod." }, { status: 400 });
  }

  try {
    if (linkedPodLead) {
      const reviewed = await prisma.$transaction(async (tx) => {
        const saved = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId: "default" } });
        if (!saved || !isRecord(saved.state)) throw new Error("WORKSPACE_MISSING");
        const state = saved.state as Record<string, unknown>;
        if (!Array.isArray(state.pods) || !Array.isArray(state.decisions)) throw new Error("WORKSPACE_MISSING");
        if (state.status !== "PENDING_APPROVAL") throw new Error("REVIEW_NOT_PENDING");
        const pods = state.pods.filter(isRecord);
        const decisions = state.decisions.filter(isRecord);
        const pod = pods.find((item) => item.lead_employee_id === session.user.employeeId);
        if (!isRecord(pod) || typeof pod.id !== "string") throw new Error("POD_NOT_ASSIGNED");
        const currentDecision = decisions.find((item) => item.pod_id === pod.id);
        if (!isRecord(currentDecision) || currentDecision.status !== "PENDING") throw new Error("REVIEW_NOT_PENDING");
        const prior = await tx.rosterApproval.findFirst({
          where: { month: String(state.month), version: Number(state.version), podId: pod.id },
          orderBy: { at: "desc" }
        });
        const latestSubmissionAt = (Array.isArray(state.changelog) ? state.changelog.filter(isRecord) : [])
          .filter((item) => item.action === "submit" && typeof item.at === "string")
          .map((item) => Date.parse(String(item.at)))
          .filter(Number.isFinite)
          .reduce((latest, at) => Math.max(latest, at), 0);
        if (prior && (prior.decision !== "REJECTED" || latestSubmissionAt <= prior.at.getTime())) throw new Error("REVIEW_NOT_PENDING");
        const podName = String(pod.name ?? "Pod");
        const actorEmail = session.user.email ?? "unknown@example.invalid";
        await tx.rosterApproval.create({ data: {
          month: String(state.month), version: Number(state.version), podId: pod.id,
          decision: String(body.decision), comment: String(body.comment), actorEmail,
          actorMethod: session.user.actorMethod
        } });
        const noticeRecord = await tx.notification.create({ data: {
          userRole: "OPS_MANAGER", type: "pod_reviewed", title: `${podName} ${String(body.decision).toLowerCase()} roster`,
          body: body.comment ? String(body.comment) : `Roster version received ${String(body.decision).toLowerCase()} approval.`, link: "/approvals"
        } });
        const notice = {
          id: noticeRecord.id, user_role: noticeRecord.userRole, recipient_employee_id: noticeRecord.recipientEmployeeId,
          type: noticeRecord.type, title: noticeRecord.title, body: noticeRecord.body, link: noticeRecord.link,
          read: false, created_at: noticeRecord.createdAt.toISOString()
        };
        return { notice, podName };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return NextResponse.json({ notice: reviewed.notice, podName: reviewed.podName });
    }

    const workspaceId = workspaceIdFor(session.user);
    const sandboxMode = workspaceId !== "default";
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId } });
      if (!saved || !isRecord(saved.state)) throw new Error("WORKSPACE_MISSING");
      const state = saved.state;
      if (state.status !== "PENDING_APPROVAL" || !Array.isArray(state.pods) || !Array.isArray(state.decisions)) throw new Error("REVIEW_NOT_PENDING");
      const pod = state.pods.find((item) => isRecord(item) && (demoOverride
        ? item.id === body.pod_id
        : item.lead_employee_id === session.user.employeeId));
      if (!isRecord(pod) || typeof pod.id !== "string") throw new Error("POD_NOT_ASSIGNED");
      const existing = state.decisions.find((item) => isRecord(item) && item.pod_id === pod.id);
      if (!isRecord(existing) || existing.status !== "PENDING") throw new Error("REVIEW_NOT_PENDING");

      const podName = String(pod.name ?? "Pod");
      const auditLabel = "approved by Ops Manager (demo override)";
      const reviewComment = demoOverride ? auditLabel : body.comment;
      const noticeRecord = sandboxMode ? null : await tx.notification.create({ data: {
        userRole: "OPS_MANAGER",
        type: "pod_reviewed",
        title: `${podName} ${String(body.decision).toLowerCase()} roster${demoOverride ? " (demo override)" : ""}`,
        body: demoOverride ? `${auditLabel} for ${podName}.` : body.comment ? String(body.comment) : `Roster version received ${String(body.decision).toLowerCase()} approval.`,
        link: "/approvals"
      } });
      const notice = {
        id: noticeRecord?.id ?? `sandbox-notice-${crypto.randomUUID()}`,
        user_role: noticeRecord?.userRole ?? "OPS_MANAGER",
        recipient_employee_id: noticeRecord?.recipientEmployeeId ?? null,
        type: noticeRecord?.type ?? "pod_reviewed",
        title: noticeRecord?.title ?? `${podName} ${String(body.decision).toLowerCase()} roster${demoOverride ? " (demo override)" : ""}`,
        body: noticeRecord?.body ?? (demoOverride ? `${auditLabel} for ${podName}.` : body.comment ? String(body.comment) : `Roster version received ${String(body.decision).toLowerCase()} approval.`),
        link: noticeRecord?.link ?? "/approvals",
        read: false,
        created_at: noticeRecord?.createdAt.toISOString() ?? new Date().toISOString()
      };
      const nextState = {
        ...state,
        status: body.decision === "REJECTED" ? "DRAFT" : state.status,
        decisions: state.decisions.map((item) => isRecord(item) && item.pod_id === pod.id
          ? { ...item, status: body.decision, comment: reviewComment }
          : item),
        changelog: [
          ...(Array.isArray(state.changelog) ? state.changelog : []),
          { id: crypto.randomUUID(), actor: demoOverride ? session.user.email ?? "Ops Manager" : session.user.email ?? session.user.employeeId, actorEmail: session.user.email ?? "", actorMethod: session.user.actorMethod, action: demoOverride ? "demo-approval-override" : "pod-review", detail: demoOverride ? `${auditLabel} for ${podName}.` : `${podName} ${body.decision}. ${body.comment}`, at: new Date().toISOString() }
        ],
        notices: [...(Array.isArray(state.notices) ? state.notices : []), notice]
      };
      const updated = await tx.rosterWorkspaceState.update({
        where: { workspaceId },
        data: { state: nextState as Prisma.InputJsonValue, revision: { increment: 1 } },
        select: { revision: true }
      });
      return { revision: updated.revision, notice };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json(updated);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    if (reason === "WORKSPACE_MISSING") return NextResponse.json({ error: "No roster workspace is initialized." }, { status: 404 });
    if (reason === "POD_NOT_ASSIGNED") return NextResponse.json({ error: "Your account is not assigned as a lead for a roster pod." }, { status: 403 });
    if (reason === "REVIEW_NOT_PENDING" || reason.includes("P2034")) return NextResponse.json({ error: "This review is no longer pending. Refresh the workspace." }, { status: 409 });
    return NextResponse.json({ error: "RosterIQ could not save this review." }, { status: 503 });
  }
}
