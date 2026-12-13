import assert from "node:assert/strict";
import test from "node:test";
import { clearSharedDemoWorkflowData } from "./reset-shared-workflow";

test("shared demo reset clears workflow records but leaves accounts and login history out of scope", async () => {
  const calls: string[] = [];
  await clearSharedDemoWorkflowData({
    listNotificationIds: async () => ["notice-1", "notice-2"],
    deleteNotificationReads: async (ids) => { calls.push("reads:" + ids.join(",")); },
    deleteLeaves: async () => { calls.push("leaves"); },
    deleteNotifications: async () => { calls.push("notifications"); },
    deleteApprovals: async () => { calls.push("approvals"); }
  });
  assert.deepEqual(calls, ["reads:notice-1,notice-2", "leaves", "notifications", "approvals"]);
  assert.equal(calls.some((call) => call.includes("accounts") || call.includes("login")), false);
});

test("shared demo reset skips receipt deletion when there are no shared notices", async () => {
  const calls: string[] = [];
  await clearSharedDemoWorkflowData({
    listNotificationIds: async () => [],
    deleteNotificationReads: async () => { calls.push("reads"); },
    deleteLeaves: async () => { calls.push("leaves"); },
    deleteNotifications: async () => { calls.push("notifications"); },
    deleteApprovals: async () => { calls.push("approvals"); }
  });
  assert.deepEqual(calls, ["leaves", "notifications", "approvals"]);
});
