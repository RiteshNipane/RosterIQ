import { Prisma, PrismaClient } from "@prisma/client";
import { execFileSync } from "node:child_process";

const prisma = new PrismaClient();
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function main() {
  if (await prisma.rosterWorkspaceState.findUnique({ where: { workspaceId: "default" }, select: { workspaceId: true } })) {
    console.log("RosterIQ workspace already exists; skipping the demo seed to preserve live data.");
    return;
  }
  const existingRosterCounts = await prisma.$transaction([
    prisma.complianceIssueSnapshot.count(),
    prisma.notification.count(),
    prisma.rosterEntry.count(),
    prisma.rosterVersion.count(),
    prisma.leave.count(),
    prisma.assignment.count(),
    prisma.coverageRule.count(),
    prisma.employeePreference.count(),
    prisma.holiday.count(),
    prisma.process.count(),
    prisma.brand.count(),
    prisma.employee.count(),
    prisma.pod.count(),
    prisma.rosterApproval.count(),
    prisma.notificationRead.count()
  ]);
  if (existingRosterCounts.some((count) => count > 0)) {
    throw new Error("Roster records exist without a workspace snapshot. Refusing to replace existing data with the demo seed.");
  }
  const payload = JSON.parse(execFileSync("python", ["-m", "engine.cli"], { cwd: process.cwd(), encoding: "utf8" })) as {
    month: string;
    brands: Array<{ id: string; name: string }>;
    pods: Array<{ id: string; name: string; lead_employee_id: string }>;
    demo_gap: { employee_id: string; employee_name: string; brand_id: string; brand_name: string; process_id: string; process_name: string; date: string; note: string };
    config: {
      employees: Array<{ id: string; name: string; pod_id: string; active: boolean; max_consecutive_days: number; weekly_offs_per_week: number }>;
      processes: Array<{ id: string; brand_id: string; name: string; calendar_type: "ALL_365" | "DAILY_EXCEPT_HOLIDAYS" | "SUNDAYS_AND_HOLIDAYS_OFF"; active: boolean }>;
      assignments: Array<{ employee_id: string; process_id: string; role: "PRIMARY" | "BACKUP"; allocation_pct: number }>;
      coverage_rules: Array<{ process_id: string; weekday: number | null; date_from: string | null; date_to: string | null; min_staff: number; priority: number }>;
      holidays: Array<{ date: string; name: string; scope: "GLOBAL" | "BRAND"; brand_id: string | null }>;
      leaves: Array<{ employee_id: string; date_from: string; date_to: string; type: "PLANNED" | "COMPOFF" | "SICK"; status: "PENDING" | "APPROVED" | "REJECTED" }>;
      preferences: Array<{ employee_id: string; preferred_off_weekdays: number[]; avoid_weekdays: number[] }>;
    };
    generated: { entries: Array<{ employee_id: string; date: string; status: string; locked: boolean; source: string }>; issues: unknown[]; metrics: unknown; trace: string[] };
  };
  const { config, brands, pods, generated } = payload;
  await prisma.$transaction(async (tx) => {
    await tx.complianceIssueSnapshot.deleteMany();
    await tx.notification.deleteMany();
    await tx.rosterEntry.deleteMany();
    await tx.rosterVersion.deleteMany();
    await tx.leave.deleteMany();
    await tx.assignment.deleteMany();
    await tx.coverageRule.deleteMany();
    await tx.employeePreference.deleteMany();
    await tx.holiday.deleteMany();
    await tx.process.deleteMany();
    await tx.brand.deleteMany();
    await tx.employee.deleteMany();
    await tx.pod.deleteMany();
    await tx.pod.createMany({ data: pods.map((pod) => ({ id: pod.id, name: pod.name })) });
    await tx.employee.createMany({ data: config.employees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      email: `${employee.id}@demo.rosteriq.local`,
      podId: employee.pod_id,
      isPodLead: pods.some((pod) => pod.lead_employee_id === employee.id),
      active: employee.active,
      maxConsecutiveDays: employee.max_consecutive_days,
      weeklyOffsPerWeek: employee.weekly_offs_per_week
    })) });
    for (const pod of pods) await tx.pod.update({ where: { id: pod.id }, data: { leadEmployeeId: pod.lead_employee_id } });
    await tx.employeePreference.createMany({ data: config.preferences.map((item) => ({
      employeeId: item.employee_id,
      preferredOffWeekdays: item.preferred_off_weekdays,
      avoidDays: item.avoid_weekdays
    })) });
    await tx.brand.createMany({ data: brands });
    await tx.process.createMany({ data: config.processes.map((item) => ({ id: item.id, brandId: item.brand_id, name: item.name, calendarType: item.calendar_type, active: item.active })) });
    await tx.assignment.createMany({ data: config.assignments.map((item) => ({ employeeId: item.employee_id, processId: item.process_id, role: item.role, allocationPct: item.allocation_pct })) });
    await tx.coverageRule.createMany({ data: config.coverage_rules.map((rule) => ({
      processId: rule.process_id,
      weekday: rule.weekday,
      dateFrom: rule.date_from ? asDate(rule.date_from) : null,
      dateTo: rule.date_to ? asDate(rule.date_to) : null,
      minStaff: rule.min_staff,
      priority: rule.priority
    })) });
    await tx.holiday.createMany({ data: config.holidays.map((holiday) => ({
      date: asDate(holiday.date), name: holiday.name, scope: holiday.scope, brandId: holiday.brand_id
    })) });
    await tx.leave.createMany({ data: config.leaves.map((leave) => ({
      employeeId: leave.employee_id,
      dateFrom: asDate(leave.date_from),
      dateTo: asDate(leave.date_to),
      type: leave.type,
      status: leave.status
    })) });
    const version = await tx.rosterVersion.create({ data: {
      month: payload.month,
      version: 1,
      status: "DRAFT",
      createdBy: "demo-ops-manager",
      generationMeta: { trace: generated.trace, metrics: generated.metrics as Prisma.InputJsonValue }
    } });
    await tx.rosterEntry.createMany({ data: generated.entries.map((entry) => ({
      rosterVersionId: version.id,
      employeeId: entry.employee_id,
      date: asDate(entry.date),
      status: entry.status as "WORK" | "WEEKLY_OFF" | "HOLIDAY" | "LEAVE" | "COMPOFF",
      locked: entry.locked,
      source: entry.source as "GENERATED" | "MANUAL" | "RESOLUTION"
    })) });
    await tx.complianceIssueSnapshot.create({ data: {
      rosterVersionId: version.id,
      issues: generated.issues as Prisma.InputJsonValue
    } });
    await tx.rosterWorkspaceState.upsert({
      where: { workspaceId: "default" },
      create: {
        workspaceId: "default",
        state: {
          month: payload.month,
          brands,
          pods,
          config,
          demo_gap: payload.demo_gap,
          entries: generated.entries,
          issues: generated.issues,
          metrics: generated.metrics,
          trace: generated.trace,
          version: 1,
          status: "DRAFT",
          versions: [],
          changelog: [],
          notices: [],
          decisions: pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" }))
        } as Prisma.InputJsonValue,
        revision: 1
      },
      update: {
        state: {
          month: payload.month,
          brands,
          pods,
          config,
          demo_gap: payload.demo_gap,
          entries: generated.entries,
          issues: generated.issues,
          metrics: generated.metrics,
          trace: generated.trace,
          version: 1,
          status: "DRAFT",
          versions: [],
          changelog: [],
          notices: [],
          decisions: pods.map((pod) => ({ pod_id: pod.id, status: "PENDING", comment: "" }))
        } as Prisma.InputJsonValue,
        revision: { increment: 1 }
      }
    });
  }, { maxWait: 10_000, timeout: 60_000 });
  const metrics = generated.metrics as { error_count: number; warning_count: number };
  console.log(`Seeded ${config.employees.length} employees, ${brands.length} brands, ${config.processes.length} processes, and ${generated.entries.length} roster cells for ${payload.month}.`);
  console.log(`The generated draft has ${metrics.error_count} hard errors and ${metrics.warning_count} warnings.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
