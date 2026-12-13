import { createHash } from "node:crypto";

export type WorkspaceUser = {
  id?: string | null;
  email?: string | null;
  role?: string | null;
};

function emailsFromEnv(value: string | undefined): Set<string> {
  return new Set((value ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean));
}

export function ownerEmails(): Set<string> {
  return emailsFromEnv(process.env.OWNER_EMAILS);
}

export function isOwnerEmail(email: string | null | undefined): boolean {
  return Boolean(email && ownerEmails().has(email.trim().toLowerCase()));
}

export function workspaceIdFor(user: WorkspaceUser | null | undefined): string {
  if (!user || user.role !== "OPS_MANAGER" || isOwnerEmail(user.email)) return "default";
  const identity = (user.id || user.email || "unknown-reviewer").trim().toLowerCase();
  const key = createHash("sha256").update(identity).digest("hex").slice(0, 32);
  return `sandbox:${key}`;
}

export function isSandboxUser(user: WorkspaceUser | null | undefined): boolean {
  return workspaceIdFor(user) !== "default";
}

export function canResetSharedBaseline(user: WorkspaceUser | null | undefined): boolean {
  return user?.role === "OPS_MANAGER" && isOwnerEmail(user.email);
}
