import assert from "node:assert/strict";
import test from "node:test";
import { writeLoginEvent, type LoginEventInput } from "./login-events";

test("login-event writer records both successful and failed attempts without credentials or IPs", async () => {
  const persisted: Array<LoginEventInput & { email: string; userAgent: string | null }> = [];
  const write = async (row: LoginEventInput & { email: string; userAgent: string | null }) => { persisted.push(row); };
  await writeLoginEvent(write, { email: "Reviewer@Example.com", role: "OPS_MANAGER", method: "GOOGLE", success: true }, "Browser/1");
  await writeLoginEvent(write, { email: "reviewer@example.com", role: "OPS_MANAGER", method: "PASSWORD", success: false }, null);
  assert.deepEqual(persisted.map(({ email, method, success }) => ({ email, method, success })), [
    { email: "reviewer@example.com", method: "GOOGLE", success: true },
    { email: "reviewer@example.com", method: "PASSWORD", success: false }
  ]);
  assert.equal("password" in persisted[0], false);
  assert.equal("ip" in persisted[0], false);
});
