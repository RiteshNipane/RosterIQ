import { headers } from "next/headers";
import type { LoginMethod } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type LoginEventInput = {
  email: string;
  role: string;
  method: LoginMethod;
  success: boolean;
};

export async function writeLoginEvent(
  write: (data: LoginEventInput & { email: string; userAgent: string | null }) => Promise<unknown>,
  input: LoginEventInput,
  userAgent: string | null
): Promise<void> {
  const email = input.email.trim().toLowerCase().slice(0, 254) || "(missing)";
  await write({ ...input, email, userAgent: userAgent?.slice(0, 1000) ?? null });
}

export async function recordLoginEvent(input: LoginEventInput): Promise<void> {
  let userAgent: string | null = null;
  try {
    const requestHeaders = await headers();
    userAgent = requestHeaders.get("user-agent")?.slice(0, 1000) ?? null;
  } catch {
    // User agent is optional; still record the attempt if request headers are unavailable.
  }
  try {
    await writeLoginEvent((data) => prisma.loginEvent.create({ data }), input, userAgent);
  } catch (error) {
    // Auth must remain available while an operator applies the migration.
    const details = typeof error === "object" && error !== null ? error as { code?: unknown } : {};
    console.error("[RosterIQ] Login event was not recorded", typeof details.code === "string" ? details.code : "database unavailable");
  }
}
