import assert from "node:assert/strict";
import test from "node:test";
import { canUseDemoApproval } from "./demo-approval";
import { findDemoGateError } from "./demo-gate";
import type { Entry, Issue } from "./types";

test("demo approval requires the deployment flag, Ops Manager role, and explicit request", () => {
  assert.equal(canUseDemoApproval({ demoMode: true, role: "OPS_MANAGER", requested: true }), true);
  assert.equal(canUseDemoApproval({ demoMode: false, role: "OPS_MANAGER", requested: true }), false);
  assert.equal(canUseDemoApproval({ demoMode: true, role: "POD_LEAD", requested: true }), false);
  assert.equal(canUseDemoApproval({ demoMode: true, role: "OPS_MANAGER", requested: false }), false);
});

test("publish-gate demo searches for a candidate that really blocks coverage without mutating the roster", async () => {
  const entries: Entry[] = [
    { employee_id: "e1", date: "2027-01-04", status: "WORK", source: "GENERATED", locked: false },
    { employee_id: "e2", date: "2027-01-05", status: "WORK", source: "GENERATED", locked: false }
  ];
  const checked: string[] = [];
  const result = await findDemoGateError(entries, [
    { employeeId: "e1", date: "2027-01-04", processId: "p1" },
    { employeeId: "e2", date: "2027-01-05", processId: "p2" }
  ], async (proposed) => {
    checked.push(proposed.find((entry) => entry.status === "LEAVE")?.date ?? "none");
    const changed = proposed.some((entry) => entry.date === "2027-01-05" && entry.status === "LEAVE");
    const issue: Issue = {
      code: "UNDER_MIN_STAFF", severity: "ERROR", date: "2027-01-05", process_id: "p2",
      employee_id: "e2", message: "Working count is below minimum.", why: "The minimum is not met.", suggestions: []
    };
    return changed ? [issue] : [];
  });

  assert.deepEqual(checked, ["none", "2027-01-04", "2027-01-05"]);
  assert.equal(result?.blocker.code, "UNDER_MIN_STAFF");
  assert.equal(entries.every((entry) => entry.status === "WORK"), true);
});
