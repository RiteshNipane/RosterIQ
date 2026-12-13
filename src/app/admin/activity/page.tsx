import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { workspaceIdFor } from "@/lib/workspace-access";

export const dynamic = "force-dynamic";

function ist(value: Date | string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium", hour12: true
  }).format(typeof value === "string" ? new Date(value) : value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default async function AdminActivityPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== "OPS_MANAGER") redirect("/login");

  const workspaceId = workspaceIdFor(session.user);
  const [loginEvents, workspace, approvals] = await Promise.all([
    prisma.loginEvent.findMany({ orderBy: { at: "desc" }, take: 100 }),
    prisma.rosterWorkspaceState.findUnique({ where: { workspaceId }, select: { state: true } }),
    workspaceId === "default" ? prisma.rosterApproval.findMany({ orderBy: { at: "desc" }, take: 100 }) : Promise.resolve([])
  ]);
  const snapshot = isRecord(workspace?.state) ? workspace.state : {};
  const snapshotAudit: Array<Record<string, unknown>> = Array.isArray(snapshot.changelog)
    ? (snapshot.changelog as unknown[]).filter(isRecord).slice(0, 100)
    : [];
  const approvalAudit: Array<Record<string, unknown>> = approvals.map((approval) => ({
    id: `approval-${approval.id}`, actor: approval.actorEmail, actorEmail: approval.actorEmail,
    actorMethod: approval.actorMethod, action: "pod-review",
    detail: `${approval.podId} ${approval.decision.toLowerCase()}. ${approval.comment}`,
    at: approval.at.toISOString()
  }));
  const audit = [...snapshotAudit, ...approvalAudit]
    .sort((left, right) => String(right.at ?? "").localeCompare(String(left.at ?? "")))
    .slice(0, 100);

  return <div className="space-y-5">
    <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">Administration</p>
      <h2 className="mt-1 text-xl font-semibold">Sign-in and roster activity</h2>
      <p className="mt-2 text-sm text-slate-600">The newest 100 sign-in attempts and {workspaceId === "default" ? "shared-baseline" : "your private sandbox"} audit entries. Times are shown in India Standard Time; passwords and IP addresses are never stored.</p>
    </section>

    <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
      <h3 className="text-lg font-semibold">Login history</h3>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead><tr className="border-b border-emerald-950/10 text-slate-500"><th className="px-3 py-2">Time (IST)</th><th className="px-3 py-2">Account</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Method</th><th className="px-3 py-2">Result</th><th className="px-3 py-2">Browser</th></tr></thead>
          <tbody>{loginEvents.map((event) => <tr key={event.id} className="border-b border-emerald-950/5">
            <td className="px-3 py-2 whitespace-nowrap">{ist(event.at)}</td><td className="px-3 py-2">{event.email}</td><td className="px-3 py-2">{event.role.replaceAll("_", " ")}</td><td className="px-3 py-2">{event.method}</td>
            <td className={`px-3 py-2 font-semibold ${event.success ? "text-emerald-800" : "text-rose-800"}`}>{event.success ? "Success" : "Failed"}</td>
            <td className="max-w-[260px] truncate px-3 py-2 text-slate-500" title={event.userAgent ?? "Not provided"}>{event.userAgent ?? "Not provided"}</td>
          </tr>)}</tbody>
        </table>
        {!loginEvents.length && <p className="mt-3 text-sm text-slate-500">No login attempts have been recorded yet. Apply the reviewer-safety migration to enable event storage.</p>}
      </div>
    </section>

    <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
      <h3 className="text-lg font-semibold">Roster audit</h3>
      <div className="mt-4 space-y-2">{audit.map((entry, index) => <article key={String(entry.id ?? index)} className="rounded-xl bg-canvas p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{String(entry.action ?? "Roster change").replaceAll("_", " ")}</p><time className="text-xs text-slate-500">{typeof entry.at === "string" ? ist(entry.at) : "Time unavailable"}</time></div>
        <p className="mt-1 text-sm text-slate-700">{String(entry.detail ?? "")}</p>
        <p className="mt-1 text-xs text-slate-500">{String(entry.actorEmail ?? entry.actor ?? "Unknown account")} · {String(entry.actorMethod ?? "method not recorded")}</p>
      </article>)}{!audit.length && <p className="text-sm text-slate-500">No shared-baseline audit entries yet.</p>}</div>
    </section>
  </div>;
}
