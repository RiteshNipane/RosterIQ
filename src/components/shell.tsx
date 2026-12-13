"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import type { ReactNode } from "react";
import { useRoster } from "@/lib/roster-context";
import { DEMO_RANGE, hasSeededConstraints } from "@/lib/demo-range";

const links = [
  ["/", "Roster workspace"],
  ["/setup", "Team setup"],
  ["/approvals", "Approvals"],
  ["/notifications", "Notifications"],
  ["/versions", "Versions and audit"]
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const roster = useRoster();
  const unread = roster.visibleNotices.filter((notice) => !notice.read).length;
  const monthLabel = roster.month
    ? new Date(`${roster.month}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : "Loading";
  const seededMonth = hasSeededConstraints(roster.month);
  const navLinks = roster.role === "OPS_MANAGER" ? [...links, ["/admin/activity", "Admin activity"]] : links;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 border-r border-emerald-950/10 bg-white px-5 py-7 lg:block">
        <Link href="/" className="text-xl font-bold tracking-tight">RosterIQ <span className="text-moss">●</span></Link>
        <p className="mb-8 mt-2 text-xs text-slate-500">OPS CONTROL ROOM</p>
        <nav className="space-y-1 text-sm">
          {navLinks.map(([href, label]) => (
            <Link key={href} href={href} className={`block rounded-xl px-4 py-3 ${path === href ? "bg-emerald-50 font-semibold text-emerald-900" : "text-slate-600"}`}>{label}</Link>
          ))}
        </nav>
      </aside>
      <div className="lg:ml-60">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-emerald-950/10 bg-canvas/95 px-4 py-4 backdrop-blur md:px-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">RosterIQ</p>
            <h1 className="text-lg font-semibold">Rosters that prove their own coverage</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2 rounded-lg border border-emerald-950/10 bg-white px-3 py-2">
              <span className="text-slate-500">Month</span>
              <input aria-label="Roster month (seeded scenarios: January and February 2027)" title="Seeded months: January-February 2027" type="month" value={roster.month} disabled={!roster.month || roster.busy || roster.role !== "OPS_MANAGER"} onChange={(event) => void roster.setMonth(event.target.value)} className="min-w-0 bg-transparent font-medium text-ink disabled:opacity-60" />
              <span className="sr-only">Current month: {monthLabel}</span>
            </label>
            {roster.role === "OPS_MANAGER" && roster.month !== "2027-01" && <button type="button" onClick={() => void roster.setMonth("2027-01")} className="rounded-lg border border-emerald-800 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50">Back to Jan 2027</button>}
            <span title={`Seeded reviewer scenarios: ${DEMO_RANGE.start} through ${DEMO_RANGE.end}`} className={`rounded-full px-3 py-2 text-xs font-medium ${seededMonth ? "bg-emerald-100 text-emerald-900" : "border border-amber-300 bg-amber-50 text-amber-950"}`}>
              {seededMonth ? "Seeded month" : "No seeded constraints"}
            </span>
            <span className="rounded-full bg-emerald-100 px-3 py-2 text-emerald-900">{roster.status === "PENDING_APPROVAL" ? "Pending" : roster.status[0] + roster.status.slice(1).toLowerCase()} · v{roster.version}</span>
            <span title={roster.persistenceStatus === "SAVED" ? "Workspace is saved to PostgreSQL" : "Workspace is running without database persistence"} className={`rounded-full px-3 py-2 text-xs ${roster.persistenceStatus === "SAVED" ? "bg-emerald-100 text-emerald-900" : roster.persistenceStatus === "SAVING" || roster.persistenceStatus === "CONNECTING" ? "bg-amber-100 text-amber-900" : "bg-rose-100 text-rose-900"}`}>
              {roster.persistenceStatus === "SAVED" ? "Database saved" : roster.persistenceStatus === "SAVING" ? "Saving…" : roster.persistenceStatus === "CONNECTING" ? "Connecting…" : "Demo only"}
            </span>
            {roster.demoMode && <span title="Demo-only publish-gate injection and manager approval override are enabled" className="rounded-full border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">Demo mode</span>}
            {roster.sandboxMode && <span className="rounded-full border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-950" title="Changes in this reviewer workspace are private to this account">Sandbox - changes are private to you</span>}
            {roster.sandboxMode && <button type="button" onClick={() => { if (window.confirm("Reset your private sandbox to a fresh copy of the shared baseline? Your sandbox edits will be lost.")) void roster.resetWorkspace("mine"); }} className="rounded-lg border border-sky-700 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-50">Reset my sandbox</button>}
            {roster.isOwner && roster.authEnabled && <button type="button" onClick={() => { if (window.confirm("Reset shared demo data to the clean January 2027 published v1 baseline? This replaces baseline roster edits and clears shared leave requests, notifications, and pod approvals. Accounts, passwords, login history, and private reviewer sandboxes are preserved.")) void roster.resetWorkspace("baseline"); }} className="rounded-lg border border-rose-700 px-3 py-2 text-xs font-semibold text-rose-900 hover:bg-rose-50">Reset demo data</button>}
            <span title={seededMonth ? "Coverage and validator metrics for the selected seeded month" : "This month has no seeded holidays or leave; metrics are only an unseeded preview"} className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">
              Health {seededMonth && roster.metrics ? `${roster.metrics.coverage_pct}% · ${roster.metrics.error_count} errors` : seededMonth ? "—" : "Unseeded preview"}
            </span>
            <Link href="/notifications" aria-label="Notifications" className="rounded-full border border-emerald-950/10 bg-white px-3 py-2">Bell <span className="ml-1 font-semibold">{unread}</span></Link>
            {!roster.authEnabled && <select aria-label="Role switcher" value={roster.role} onChange={(event) => roster.setRole(event.target.value as typeof roster.role)} className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">
              <option value="OPS_MANAGER">Ops Manager</option>
              <option value="POD_LEAD">Pod Lead</option>
              <option value="EMPLOYEE">Employee</option>
            </select>}
            {roster.authEnabled && <span className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">{roster.actor}</span>}
            {roster.authEnabled && <button type="button" onClick={() => void signOut({ redirectTo: "/login" })} className="rounded-lg border border-emerald-800 bg-emerald-800 px-3 py-2 font-semibold text-white hover:bg-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">Sign out</button>}
            {!roster.authEnabled && roster.role === "POD_LEAD" && <select aria-label="Pod" value={roster.podId} onChange={(event) => roster.setPodId(event.target.value)} className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">{roster.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}</select>}
            {!roster.authEnabled && roster.role === "EMPLOYEE" && <select aria-label="Employee" value={roster.employeeId} onChange={(event) => roster.setEmployeeId(event.target.value)} className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">{roster.config?.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>}
          </div>
        </header>
        <nav className="flex gap-2 overflow-auto border-b border-emerald-950/10 px-4 py-2 text-sm lg:hidden">
          {navLinks.map(([href, label]) => <Link key={href} href={href} className={`whitespace-nowrap rounded-full px-3 py-1.5 ${path === href ? "bg-ink text-white" : "bg-white text-slate-600"}`}>{label}</Link>)}
        </nav>
        <div className="px-4 py-5 md:px-8">
          {roster.error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{roster.error}</p>}
          {roster.ready && !seededMonth && <p role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            Demo data (leaves, holidays) is seeded for Jan-Feb 2027 only. {monthLabel} is a preview without seeded constraints; coverage health is not certified.
          </p>}
          {!roster.ready && !roster.error && <p className="rounded-xl bg-white p-6 text-sm text-slate-600">Loading the monthly roster from the Python engine…</p>}
          {roster.ready && children}
        </div>
      </div>
      {roster.toast && <div className="fixed bottom-4 right-4 z-30 max-w-sm rounded-xl border border-emerald-950/10 bg-ink px-4 py-3 text-sm text-white shadow-lg" role="status">{roster.toast}<button className="ml-3 underline" onClick={roster.dismissToast}>Close</button></div>}
    </div>
  );
}
