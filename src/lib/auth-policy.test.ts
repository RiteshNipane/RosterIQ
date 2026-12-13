import assert from "node:assert/strict";
import type { UserRole } from "@prisma/client";
import test from "node:test";
import { googleRoleForEmail, isGoogleEmailAllowed, normalizeEmailList, persistGoogleRoleForSignIn } from "./auth-policy";

test("reviewer Google accounts are allowed and promoted even when employee data says EMPLOYEE", () => {
  const reviewers = normalizeEmailList(" Reviewer@Example.com, other@example.com ");
  const owners = normalizeEmailList("owner@example.com");
  assert.equal(isGoogleEmailAllowed("reviewer@example.com", new Set(), reviewers, owners), true);
  assert.equal(googleRoleForEmail("reviewer@example.com", "EMPLOYEE", reviewers, owners), "OPS_MANAGER");
  assert.equal(googleRoleForEmail("person@example.com", "POD_LEAD", reviewers, owners), "POD_LEAD");
  assert.equal(googleRoleForEmail("owner@example.com", "EMPLOYEE", reviewers, owners), "OPS_MANAGER");
  assert.equal(isGoogleEmailAllowed("other@example.com", new Set(), reviewers, owners), true);
});

test("Google reviewer sign-in upgrades an existing employee account role", async () => {
  const employeeRow: { email: string; role: UserRole; employeeId: string | null } = { email: "reviewer@example.com", role: "EMPLOYEE", employeeId: "e03" };
  const role = await persistGoogleRoleForSignIn(
    employeeRow.email,
    "EMPLOYEE",
    new Set(["reviewer@example.com"]),
    new Set(),
    undefined,
    async (nextRole) => { employeeRow.role = nextRole; employeeRow.employeeId = null; }
  );
  assert.equal(role, "OPS_MANAGER");
  assert.deepEqual(employeeRow, { email: "reviewer@example.com", role: "OPS_MANAGER", employeeId: null });
});
