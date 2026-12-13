import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWorkspaceForSave, workspaceSaveFingerprint } from "./workspace-save";
import type { WorkspaceSnapshot } from "./types";

const snapshot = {
  month: "2027-01",
  brands: [], pods: [], config: {}, demo_gap: {},
  entries: [], issues: [], metrics: {}, trace: [], version: 1, status: "DRAFT",
  versions: [], changelog: [], notices: [{ id: "notice-1", user_role: "OPS_MANAGER", type: "review", title: "Review", body: "", read: false, created_at: "2027-01-01T00:00:00.000Z" }],
  decisions: []
} as unknown as WorkspaceSnapshot;

test("notification read receipts do not change the persisted roster snapshot fingerprint", () => {
  const read = { ...snapshot, notices: snapshot.notices.map((notice) => ({ ...notice, read: true })) };
  assert.equal(workspaceSaveFingerprint(snapshot), workspaceSaveFingerprint(read));
  assert.equal(normalizeWorkspaceForSave(read).notices[0].read, false);
});

test("month content remains part of roster saves after the viewer selects it", () => {
  assert.notEqual(workspaceSaveFingerprint(snapshot), workspaceSaveFingerprint({ ...snapshot, month: "2027-02" }));
});
