import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { isOwnerEmail } from "@/lib/workspace-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user || session.user.role !== "OPS_MANAGER" || !isOwnerEmail(session.user.email)) {
    return NextResponse.json({ error: "Only an owner Ops Manager can change shared employee credentials." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Provide a valid employee and password." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Provide a valid employee and password." }, { status: 400 });
  }
  const employeeId = "employeeId" in body && typeof body.employeeId === "string" ? body.employeeId : "";
  const password = "password" in body && typeof body.password === "string" ? body.password : "";
  if (!employeeId || password.length < 12 || password.length > 128) {
    return NextResponse.json({ error: "Choose an employee and a password between 12 and 128 characters." }, { status: 400 });
  }

  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, email: true, active: true } });
  if (!employee?.active) return NextResponse.json({ error: "That active roster employee was not found." }, { status: 404 });
  if (!employee.email.trim()) return NextResponse.json({ error: "Add a roster email to this employee before setting a password." }, { status: 409 });

  const passwordHash = await hashPassword(password);
  await prisma.employeeCredential.upsert({
    where: { employeeId },
    create: { employeeId, passwordHash },
    update: { passwordHash, failedAttempts: 0, lockedUntil: null }
  });
  return NextResponse.json({ saved: true });
}
