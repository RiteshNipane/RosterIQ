import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { canResetSharedBaseline, isSandboxUser, workspaceIdFor } from "@/lib/workspace-access";
import { createCleanPublishedBaseline } from "@/lib/reset-demo-state";
import { clearSharedDemoWorkflowData } from "@/lib/reset-shared-workflow";
import type { DemoPayload } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user || session.user.role !== "OPS_MANAGER") return NextResponse.json({ error: "An Ops Manager sign-in is required." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Reset request must be valid JSON." }, { status: 400 }); }
  const scope = typeof body === "object" && body !== null && "scope" in body ? String((body as { scope: unknown }).scope) : "";
  const userWorkspaceId = workspaceIdFor(session.user);
  let workspaceId = userWorkspaceId;
  let nextState: unknown;

  if (scope === "baseline") {
    if (!canResetSharedBaseline(session.user)) return NextResponse.json({ error: "Only an owner can reset the shared baseline." }, { status: 403 });
    try {
      const seedResponse = await fetch(new URL("/api/engine", request.url), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "demo", month: "2027-01" }), cache: "no-store"
      });
      if (!seedResponse.ok) throw new Error("The Python engine could not generate the January seed.");
      nextState = createCleanPublishedBaseline(await seedResponse.json() as DemoPayload);
      workspaceId = "default";
    } catch {
      return NextResponse.json({ error: "Could not generate the clean January baseline. Check the Python engine." }, { status: 503 });
    }
  } else if (scope === "mine") {
    if (!isSandboxUser(session.user)) return NextResponse.json({ error: "This account does not have a private reviewer sandbox." }, { status: 403 });
    const baseline = await prisma.rosterWorkspaceState.findUnique({ where: { workspaceId: "default" }, select: { state: true } });
    if (!baseline) return NextResponse.json({ error: "The shared baseline is not initialized." }, { status: 503 });
    nextState = baseline.state;
  } else {
    return NextResponse.json({ error: "Choose baseline or mine as the reset scope." }, { status: 400 });
  }

  try {
    const save = (client: typeof prisma) => client.rosterWorkspaceState.upsert({
        where: { workspaceId },
        create: { workspaceId, state: nextState as Prisma.InputJsonValue, revision: 1 },
        update: { state: nextState as Prisma.InputJsonValue, revision: { increment: 1 } }
      });
    const saved = scope === "baseline"
      ? await prisma.$transaction(async (tx) => {
          await clearSharedDemoWorkflowData({
            listNotificationIds: async () => (await tx.notification.findMany({ select: { id: true } })).map((notice) => notice.id),
            deleteNotificationReads: (ids) => tx.notificationRead.deleteMany({ where: { noticeId: { in: ids } } }),
            deleteLeaves: () => tx.leave.deleteMany({}),
            deleteNotifications: () => tx.notification.deleteMany({}),
            deleteApprovals: () => tx.rosterApproval.deleteMany({})
          });
          return tx.rosterWorkspaceState.upsert({
            where: { workspaceId },
            create: { workspaceId, state: nextState as Prisma.InputJsonValue, revision: 1 },
            update: { state: nextState as Prisma.InputJsonValue, revision: { increment: 1 } }
          });
        })
      : await save(prisma);
    return NextResponse.json({ revision: saved.revision, scope });
  } catch {
    return NextResponse.json({ error: "Could not reset the roster workspace. Check the database migration and connection." }, { status: 503 });
  }
}
