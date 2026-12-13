import assert from "node:assert/strict";
import test from "node:test";
import { writeSandboxSnapshot } from "./sandbox-snapshot";

test("reviewer sandbox edits cannot mutate the shared baseline snapshot", async () => {
  const workspaces = new Map<string, { state: string; revision: number }>([["default", { state: "published baseline", revision: 4 }], ["sandbox:user-a", { state: "review copy", revision: 1 }]]);
  const before = structuredClone(workspaces.get("default"));
  await writeSandboxSnapshot(workspaces.get("sandbox:user-a") ?? null, 1, async (_action, revision) => {
    workspaces.set("sandbox:user-a", { state: "reviewer edited this", revision });
  });
  assert.deepEqual(workspaces.get("default"), before);
  assert.deepEqual(workspaces.get("sandbox:user-a"), { state: "reviewer edited this", revision: 2 });
});
