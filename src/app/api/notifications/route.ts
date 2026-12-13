import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { workspaceIdFor } from "@/lib/workspace-access";
import { isNoticeVisible } from "@/lib/notice-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  if (session.user.role !== "OPS_MANAGER" && !session.user.employeeId) return NextResponse.json({ error: "This account is not linked to a roster employee." }, { status: 403 });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Notification update must be valid JSON." }, { status: 400 }); }
  if (!isRecord(body) || !Array.isArray(body.ids) || body.ids.length > 500 || body.ids.some((id) => typeof id !== "string")) {
    return NextResponse.json({ error: "Provide up to 500 notification IDs." }, { status: 400 });
  }
  const ids = [...new Set(body.ids as string[])];
  if (!ids.length) return NextResponse.json({ updated: 0 });

  try {
    const workspaceId = workspaceIdFor(session.user);
    const sandboxMode = workspaceId !== "default";
    const saved = await prisma.rosterWorkspaceState.findUnique({ where: { workspaceId }, select: { state: true } });
    if (!saved || !isRecord(saved.state)) return NextResponse.json({ error: "No roster workspace is initialized." }, { status: 503 });

    const allowedIds = new Set<string>();
    for (const notice of Array.isArray(saved.state.notices) ? saved.state.notices : []) {
      if (isRecord(notice) && ids.includes(String(notice.id)) && isNoticeVisible(notice, session.user.role ?? "", session.user.employeeId ?? null)) {
        allowedIds.add(String(notice.id));
      }
    }

    // Shared notification rows are visible only to their addressed role/employee.
    // Private reviewer sandboxes may mark only IDs present in their own snapshot.
    if (!sandboxMode && allowedIds.size < ids.length) {
      const candidates = await prisma.notification.findMany({
        where: {
          id: { in: ids.filter((id) => !allowedIds.has(id)) },
          ...(session.user.role === "OPS_MANAGER"
            ? { userRole: "OPS_MANAGER" }
            : { recipientEmployeeId: session.user.employeeId ?? undefined })
        },
        select: { id: true }
      });
      for (const candidate of candidates) allowedIds.add(candidate.id);
    }

    if (allowedIds.size) {
      await prisma.notificationRead.createMany({
        data: [...allowedIds].map((noticeId) => ({ userId: session.user.id, noticeId })),
        skipDuplicates: true
      });
    }
    return NextResponse.json({ updated: allowedIds.size });
  } catch {
    return NextResponse.json({ error: "RosterIQ could not update notification read state." }, { status: 503 });
  }
}
