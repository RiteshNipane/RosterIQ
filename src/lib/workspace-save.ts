import type { WorkspaceSnapshot } from "./types";

export function normalizeWorkspaceForSave(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    ...snapshot,
    notices: snapshot.notices.map((notice) => ({ ...notice, read: false }))
  };
}

export function workspaceSaveFingerprint(snapshot: WorkspaceSnapshot): string {
  return JSON.stringify(normalizeWorkspaceForSave(snapshot));
}
