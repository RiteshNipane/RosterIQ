import { Prisma, PrismaClient } from "@prisma/client";
import { execFileSync } from "node:child_process";
import { createCleanPublishedBaseline } from "../src/lib/reset-demo-state";
import { clearSharedDemoWorkflowData } from "../src/lib/reset-shared-workflow";
import type { DemoPayload } from "../src/lib/types";

const prisma = new PrismaClient();

async function main() {
  if (!process.argv.includes("--confirm")) {
    throw new Error("No database was changed. Re-run explicitly with --confirm after applying migrations.");
  }
  const raw = execFileSync("python", ["-m", "engine.cli"], { cwd: process.cwd(), encoding: "utf8" });
  const baseline = createCleanPublishedBaseline(JSON.parse(raw) as DemoPayload);
  const saved = await prisma.$transaction(async (tx) => {
    await clearSharedDemoWorkflowData({
      listNotificationIds: async () => (await tx.notification.findMany({ select: { id: true } })).map((notice) => notice.id),
      deleteNotificationReads: (ids) => tx.notificationRead.deleteMany({ where: { noticeId: { in: ids } } }),
      deleteLeaves: () => tx.leave.deleteMany({}),
      deleteNotifications: () => tx.notification.deleteMany({}),
      deleteApprovals: () => tx.rosterApproval.deleteMany({})
    });
    return tx.rosterWorkspaceState.upsert({
      where: { workspaceId: "default" },
      create: { workspaceId: "default", state: baseline as Prisma.InputJsonValue, revision: 1 },
      update: { state: baseline as Prisma.InputJsonValue, revision: { increment: 1 } }
    });
  });
  console.log(`Reset the shared workspace to ${baseline.month} published v1: ${baseline.metrics.coverage_pct}% coverage, ${baseline.metrics.error_count} hard errors (revision ${saved.revision}).`);
  console.log("Shared leaves, notifications, notification receipts, pod approvals, and the roster snapshot were reset.");
  console.log("Account identities, passwords, LoginEvents, and reviewer sandboxes were preserved.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
