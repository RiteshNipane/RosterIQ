import assert from "node:assert/strict";
import test from "node:test";
import { isNoticeVisible } from "./notice-access";

test("notification visibility is limited to the account's role or employee id", () => {
  const managerNotice = { user_role: "OPS_MANAGER", recipient_employee_id: null };
  const employeeNotice = { user_role: "EMPLOYEE", recipient_employee_id: "e01" };
  assert.equal(isNoticeVisible(managerNotice, "OPS_MANAGER", null), true);
  assert.equal(isNoticeVisible(managerNotice, "EMPLOYEE", "e01"), false);
  assert.equal(isNoticeVisible(employeeNotice, "EMPLOYEE", "e01"), true);
  assert.equal(isNoticeVisible(employeeNotice, "EMPLOYEE", "e02"), false);
  assert.equal(isNoticeVisible(employeeNotice, "POD_LEAD", "e01"), true);
});
