import assert from "node:assert/strict";
import test from "node:test";
import { canUseDemoApproval } from "./demo-approval";

test("demo approval requires the deployment flag, Ops Manager role, and explicit request", () => {
  assert.equal(canUseDemoApproval({ demoMode: true, role: "OPS_MANAGER", requested: true }), true);
  assert.equal(canUseDemoApproval({ demoMode: false, role: "OPS_MANAGER", requested: true }), false);
  assert.equal(canUseDemoApproval({ demoMode: true, role: "POD_LEAD", requested: true }), false);
  assert.equal(canUseDemoApproval({ demoMode: true, role: "OPS_MANAGER", requested: false }), false);
});
