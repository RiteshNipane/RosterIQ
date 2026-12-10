import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  if (session.user.role !== "OPS_MANAGER" && !session.user.employeeId) return NextResponse.json({ error: "This account is not linked to a roster employee." }, { status: 403 });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Notification update must be valid JSON." }, { status: 400 }); }
  if (!isRecord(body) || !Array.isArray(body.ids) || body.ids.length > 500 || body.ids.some((id) => typeof id !== "string")) {
    return NextResponse.json({ error: "Provide up to 500 notification IDs." }, { status: 400 });
  }
  const ids = body.ids as string[];
  if (!ids.length) return NextResponse.json({ updated: 0 });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const permission = session.user.role === "OPS_MANAGER"
        ? (notice: Record<string, unknown>) => notice.user_role === "OPS_MANAGER"
        : (notice: Record<string, unknown>) => notice.recipient_employee_id === session.user.employeeId;
      const saved = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId: "default" } });
      if (!saved || !isRecord(saved.state)) throw new Error("WORKSPACE_MISSING");
      const state = saved.state;
      const allowedIds = new Set<string>();
      for (const notice of (Array.isArray(state.notices) ? state.notices : [])) {
        if (isRecord(notice) && ids.includes(String(notice.id)) && permission(notice)) allowedIds.add(String(notice.id));
      }
      const where: Prisma.NotificationWhereInput = session.user.role === "OPS_MANAGER"
        ? { id: { in: [...allowedIds] }, userRole: "OPS_MANAGER" }
        : { id: { in: [...allowedIds] }, recipientEmployeeId: session.user.employeeId };
      await tx.notification.updateMany({ where, data: { readAt: new Date() } });
      const notices = Array.isArray(state.notices) ? state.notices.map((notice) => isRecord(notice) && allowedIds.has(String(notice.id)) ? { ...notice, read: true } : notice) : [];
      const updated = await tx.rosterWorkspaceState.update({
        where: { workspaceId: "default" },
        data: { state: { ...state, notices } as Prisma.InputJsonValue, revision: { increment: 1 } }
      });
      return { count: allowedIds.size, revision: updated.revision };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ updated: result.count, revision: result.revision });
  } catch (error) {
    if (error instanceof Error && error.message === "WORKSPACE_MISSING") return NextResponse.json({ error: "No roster workspace is initialized." }, { status: 503 });
    return NextResponse.json({ error: "RosterIQ could not update notifications." }, { status: 503 });
  }
}
