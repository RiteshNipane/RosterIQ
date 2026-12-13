import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { workspaceIdFor } from "@/lib/workspace-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function date(value: string) {
  return new Date(`${value}T00:00:00.000Z`);
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Leave request must be valid JSON." }, { status: 400 }); }
  if (!isRecord(body) || typeof body.employee_id !== "string" || !validDate(body.date_from) || !validDate(body.date_to)
    || body.date_from > body.date_to || !["PLANNED", "COMPOFF", "SICK"].includes(String(body.type))) {
    return NextResponse.json({ error: "Provide a valid employee, leave type, and date range." }, { status: 400 });
  }
  const employeeId = body.employee_id as string;
  const dateFrom = body.date_from as string;
  const dateTo = body.date_to as string;
  const leaveType = body.type as "PLANNED" | "COMPOFF" | "SICK";
  const workspaceId = workspaceIdFor(session.user);
  const sandboxMode = workspaceId !== "default";
  if (session.user.role !== "OPS_MANAGER" && employeeId !== session.user.employeeId) {
    return NextResponse.json({ error: "You can request leave only for your linked employee account." }, { status: 403 });
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { id: true, name: true } });
      if (!employee) throw new Error("EMPLOYEE_MISSING");
      const leave = {
        employee_id: employeeId,
        date_from: dateFrom,
        date_to: dateTo,
        type: leaveType,
        status: "PENDING" as const
      };
      let record: { id: string };
      if (sandboxMode) {
        const saved = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId } });
        const state = saved?.state;
        if (!isRecord(state) || !isRecord(state.config)) throw new Error("WORKSPACE_MISSING");
        const config = state.config;
        const previousLeaves = Array.isArray(config.leaves) ? config.leaves as unknown[] : [];
        const existing = previousLeaves.some((item: unknown) => isRecord(item)
          && item.employee_id === leave.employee_id && item.date_from === leave.date_from && item.date_to === leave.date_to && item.type === leave.type && item.status === "PENDING");
        if (existing) throw new Error("LEAVE_EXISTS");
        record = { id: `sandbox-${crypto.randomUUID()}` };
        const notice = {
          id: `sandbox-notice-${crypto.randomUUID()}`, user_role: "OPS_MANAGER", recipient_employee_id: null,
          type: "leave_requested", title: `${employee.name} requested leave`,
          body: `${leave.type} leave from ${leave.date_from} to ${leave.date_to}.`, link: "/setup",
          read: false, created_at: new Date().toISOString()
        };
        await tx.rosterWorkspaceState.update({
          where: { workspaceId },
          data: {
            state: {
              ...state,
              config: { ...config, leaves: [...previousLeaves, leave] },
              notices: [...(Array.isArray(state.notices) ? state.notices : []), notice]
            } as Prisma.InputJsonValue,
            revision: { increment: 1 }
          }
        });
        return { record, notice, revision: undefined };
      }

      const existing = await tx.leave.findFirst({ where: {
        employeeId: leave.employee_id, dateFrom: date(dateFrom), dateTo: date(dateTo), type: leave.type, status: "PENDING"
      }, select: { id: true } });
      if (existing) throw new Error("LEAVE_EXISTS");
      record = await tx.leave.create({ data: {
        employeeId: leave.employee_id, dateFrom: date(dateFrom), dateTo: date(dateTo), type: leave.type, status: "PENDING"
      }, select: { id: true } });
      const noticeRecord = sandboxMode ? null : await tx.notification.create({ data: {
        userRole: "OPS_MANAGER", type: "leave_requested", title: `${employee.name} requested leave`,
        body: `${leave.type} leave from ${leave.date_from} to ${leave.date_to}.`, link: "/setup"
      } });
      const notice = {
        id: noticeRecord?.id ?? `sandbox-notice-${crypto.randomUUID()}`,
        user_role: noticeRecord?.userRole ?? "OPS_MANAGER",
        recipient_employee_id: noticeRecord?.recipientEmployeeId ?? null,
        type: noticeRecord?.type ?? "leave_requested",
        title: noticeRecord?.title ?? `${employee.name} requested leave`,
        body: noticeRecord?.body ?? `${leave.type} leave from ${leave.date_from} to ${leave.date_to}.`,
        link: noticeRecord?.link ?? "/setup",
        read: false,
        created_at: noticeRecord?.createdAt.toISOString() ?? new Date().toISOString()
      };
      // Employee leave requests are their own relational records. They must not
      // rewrite the published/shared roster snapshot or bump its revision.
      return { record, notice, revision: undefined };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ id: created.record.id, notice: created.notice, revision: created.revision }, { status: 201 });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    if (reason === "EMPLOYEE_MISSING") return NextResponse.json({ error: "Employee account was not found." }, { status: 404 });
    if (reason === "WORKSPACE_MISSING") return NextResponse.json({ error: "No roster workspace is initialized." }, { status: 503 });
    if (reason === "LEAVE_EXISTS" || reason.includes("P2034")) return NextResponse.json({ error: "That pending leave request already exists or changed. Refresh and try again." }, { status: 409 });
    return NextResponse.json({ error: "RosterIQ could not save the leave request." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  if (session.user.role !== "OPS_MANAGER") return NextResponse.json({ error: "Only the ops manager can decide leave requests." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Leave decision must be valid JSON." }, { status: 400 }); }
  if (!isRecord(body) || typeof body.employee_id !== "string" || !validDate(body.date_from) || !validDate(body.date_to)
    || body.date_from > body.date_to || !["PLANNED", "COMPOFF", "SICK"].includes(String(body.type)) || (body.decision !== "APPROVED" && body.decision !== "REJECTED")) {
    return NextResponse.json({ error: "Provide a valid leave request and decision." }, { status: 400 });
  }
  const employeeId = body.employee_id as string;
  const dateFrom = body.date_from as string;
  const dateTo = body.date_to as string;
  const leaveType = body.type as "PLANNED" | "COMPOFF" | "SICK";
  const decision = body.decision as "APPROVED" | "REJECTED";
  const workspaceId = workspaceIdFor(session.user);
  const sandboxMode = workspaceId !== "default";
  try {
    const changed = await prisma.$transaction(async (tx) => {
      const saved = await tx.rosterWorkspaceState.findUnique({ where: { workspaceId } });
      const state = saved?.state;
      if (!isRecord(state) || !isRecord(state.config)) throw new Error("WORKSPACE_MISSING");
      const config = state.config;
      const existingLeaves = Array.isArray(config.leaves) ? config.leaves as unknown[] : [];
      const matchingLeave = existingLeaves.some((item: unknown) => isRecord(item)
        && item.employee_id === employeeId && item.date_from === dateFrom && item.date_to === dateTo && item.type === leaveType && item.status === "PENDING");
      if (sandboxMode && !matchingLeave) throw new Error("LEAVE_NOT_PENDING");
      const result = sandboxMode ? { count: 1 } : await tx.leave.updateMany({
        where: {
          employeeId,
          dateFrom: date(dateFrom),
          dateTo: date(dateTo),
          type: leaveType,
          status: "PENDING"
        },
        data: { status: decision }
      });
      if (!result.count) throw new Error("LEAVE_NOT_PENDING");
      const leaves = existingLeaves.map((item: unknown) => isRecord(item)
        && item.employee_id === employeeId && item.date_from === dateFrom && item.date_to === dateTo && item.type === leaveType
        ? { ...item, status: decision }
        : item);
      const workspace = await tx.rosterWorkspaceState.update({
        where: { workspaceId },
        data: { state: { ...state, config: { ...config, leaves } } as Prisma.InputJsonValue, revision: { increment: 1 } }
      });
      return { count: result.count, revision: workspace.revision };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ updated: changed.count, revision: changed.revision });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    if (reason === "LEAVE_NOT_PENDING") return NextResponse.json({ error: "That leave request is no longer pending." }, { status: 409 });
    if (reason === "WORKSPACE_MISSING") return NextResponse.json({ error: "No roster workspace is initialized." }, { status: 503 });
    return NextResponse.json({ error: "RosterIQ could not save the leave decision." }, { status: 503 });
  }
}
