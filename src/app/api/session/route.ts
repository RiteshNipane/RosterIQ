import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { isOwnerEmail, isSandboxUser } from "@/lib/workspace-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const enabled = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";
  const demoMode = process.env.DEMO_MODE === "true";
  if (!enabled) return NextResponse.json({ enabled: false, demoMode, role: "OPS_MANAGER", employeeId: "e01", sandboxMode: false, isOwner: true, actorMethod: "PASSWORD" });
  const session = await auth();
  if (!session?.user) return NextResponse.json({ enabled: true, authenticated: false }, { status: 401 });
  return NextResponse.json({
    enabled: true,
    authenticated: true,
    demoMode,
    role: session.user.role ?? "EMPLOYEE",
    employeeId: session.user.employeeId ?? null,
    email: session.user.email,
    sandboxMode: isSandboxUser(session.user),
    isOwner: isOwnerEmail(session.user.email),
    actorMethod: session.user.actorMethod
  });
}
