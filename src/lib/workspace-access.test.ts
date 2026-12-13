import assert from "node:assert/strict";
import test from "node:test";
import { canResetSharedBaseline, isSandboxUser, workspaceIdFor } from "./workspace-access";

test("owner managers use the shared workspace while reviewer managers get stable private keys", () => {
  const previous = process.env.OWNER_EMAILS;
  process.env.OWNER_EMAILS = "owner@example.com";
  try {
    assert.equal(workspaceIdFor({ id: "user-1", email: "owner@example.com", role: "OPS_MANAGER" }), "default");
    const first = workspaceIdFor({ id: "reviewer-9", email: "reviewer@example.com", role: "OPS_MANAGER" });
    assert.match(first, /^sandbox:[a-f0-9]{32}$/);
    assert.equal(workspaceIdFor({ id: "reviewer-9", email: "reviewer@example.com", role: "OPS_MANAGER" }), first);
    assert.notEqual(workspaceIdFor({ id: "reviewer-10", email: "reviewer@example.com", role: "OPS_MANAGER" }), first);
    assert.equal(isSandboxUser({ id: "reviewer-9", role: "OPS_MANAGER" }), true);
    assert.equal(canResetSharedBaseline({ email: "owner@example.com", role: "OPS_MANAGER" }), true);
    assert.equal(canResetSharedBaseline({ email: "reviewer@example.com", role: "OPS_MANAGER" }), false);
  } finally {
    if (previous === undefined) delete process.env.OWNER_EMAILS;
    else process.env.OWNER_EMAILS = previous;
  }
});
