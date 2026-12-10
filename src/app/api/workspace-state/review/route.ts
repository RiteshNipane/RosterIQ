import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  if (session.user.role !== "POD_LEAD" || !session.user.employeeId) {
    return NextResponse.json({ error: "A linked pod lead account is required." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Review request must be valid JSON." }, { status: 400 });
  }
  if (!isRecord(body) || (body.decision !== "APPROVED" && body.decision !== "REJECTED") || typeof body.comment !== "string" || body.comment.length > 2000) {
    return NextResponse.json({ error: "Provide a valid decision and a comment under 2,000 characters." }, { status: 400 });
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId: "default" } });
      if (!saved || !isRecord(saved.state)) throw new Error("WORKSPACE_MISSING");
      const state = saved.state;
      if (state.status !== "PENDING_APPROVAL" || !Array.isArray(state.pods) || !Array.isArray(state.decisions)) throw new Error("REVIEW_NOT_PENDING");
      const pod = state.pods.find((item) => isRecord(item) && item.lead_employee_id === session.user.employeeId);
      if (!isRecord(pod) || typeof pod.id !== "string") throw new Error("POD_NOT_ASSIGNED");
      const existing = state.decisions.find((item) => isRecord(item) && item.pod_id === pod.id);
      if (!isRecord(existing) || existing.status !== "PENDING") throw new Error("REVIEW_NOT_PENDING");

      const noticeRecord = await tx.notification.create({ data: {
        userRole: "OPS_MANAGER",
        type: "pod_reviewed",
        title: `${String(pod.name ?? "Pod")} ${String(body.decision).toLowerCase()} roster`,
        body: body.comment ? String(body.comment) : `Roster version received ${String(body.decision).toLowerCase()} approval.`,
        link: "/approvals"
      } });
      const notice = {
        id: noticeRecord.id,
        user_role: noticeRecord.userRole,
        recipient_employee_id: noticeRecord.recipientEmployeeId,
        type: noticeRecord.type,
        title: noticeRecord.title,
        body: noticeRecord.body,
        link: noticeRecord.link,
        read: false,
        created_at: noticeRecord.createdAt.toISOString()
      };
      const nextState = {
        ...state,
        status: body.decision === "REJECTED" ? "DRAFT" : state.status,
        decisions: state.decisions.map((item) => isRecord(item) && item.pod_id === pod.id
          ? { ...item, status: body.decision, comment: body.comment }
          : item),
        changelog: [
          ...(Array.isArray(state.changelog) ? state.changelog : []),
          { id: crypto.randomUUID(), actor: session.user.email ?? session.user.employeeId, action: "pod-review", detail: `${String(pod.name ?? "Pod")} ${body.decision}. ${body.comment}`, at: new Date().toISOString() }
        ],
        notices: [...(Array.isArray(state.notices) ? state.notices : []), notice]
      };
      const updated = await tx.rosterWorkspaceState.update({
        where: { workspaceId: "default" },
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
