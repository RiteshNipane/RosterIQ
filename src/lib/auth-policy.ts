import type { UserRole } from "@prisma/client";

export function normalizeEmailList(value: string | undefined): Set<string> {
  return new Set((value ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean));
}

export function isGoogleEmailAllowed(email: string, allowed: Set<string>, reviewers: Set<string>, owners: Set<string>, opsManagerEmail?: string): boolean {
  const normalized = email.trim().toLowerCase();
  return allowed.has(normalized) || reviewers.has(normalized) || owners.has(normalized) || normalized === opsManagerEmail?.trim().toLowerCase();
}

export function googleRoleForEmail(email: string, employeeRole: UserRole, reviewers: Set<string>, owners: Set<string>, opsManagerEmail?: string): UserRole {
  const normalized = email.trim().toLowerCase();
  return reviewers.has(normalized) || owners.has(normalized) || normalized === opsManagerEmail?.trim().toLowerCase()
    ? "OPS_MANAGER"
    : employeeRole;
}

export async function persistGoogleRoleForSignIn(
  email: string,
  employeeRole: UserRole,
  reviewers: Set<string>,
  owners: Set<string>,
  opsManagerEmail: string | undefined,
  persist: (role: UserRole) => Promise<void>
): Promise<UserRole> {
  const role = googleRoleForEmail(email, employeeRole, reviewers, owners, opsManagerEmail);
  await persist(role);
  return role;
}
