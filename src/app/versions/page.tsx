"use client";

import { useRoster } from "@/lib/roster-context";

export default function VersionsPage() {
  const roster = useRoster();
  const current = { version: roster.version, status: roster.status, entries: roster.entries, metrics: roster.metrics, month: roster.month, savedAt: "Current draft" };
  const snapshots = [...roster.versions].reverse();
  return <div className="space-y-5">
    <section className="rounded-2xl border border-emerald-950/10 bg-white p-5"><p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">Audit trail</p><h2 className="mt-1 text-xl font-semibold">Versions and changes</h2><p className="mt-2 text-sm text-slate-600">Changing months archives the current roster here. Ops Managers can restore any saved month as a new draft.</p></section>
    <section className="grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-emerald-950/10 bg-white p-5"><h3 className="font-semibold">v{current.version} · {current.status.replaceAll("_", " ")} · {current.month} (current)</h3><p className="mt-2 text-sm text-slate-500">{current.entries.length} roster cells · {current.metrics?.error_count ?? 0} hard errors · {current.metrics?.warning_count ?? 0} warnings</p></article>
      {snapshots.map((snapshot, index) => {
        const previous = snapshots[index + 1]?.entries ?? [];
        const prior = new Map(previous.map((entry) => [`${entry.employee_id}|${entry.date}`, entry.status]));
        const changed = snapshot.entries.filter((entry) => prior.get(`${entry.employee_id}|${entry.date}`) !== entry.status).length;
        return <article key={`${snapshot.version}-${snapshot.savedAt}`} className="rounded-2xl border border-emerald-950/10 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">v{snapshot.version} · {snapshot.status.replaceAll("_", " ")} · {snapshot.month ?? "legacy snapshot"}</h3><span className="text-xs text-slate-500">{new Date(snapshot.savedAt).toLocaleString()}</span></div><p className="mt-2 text-sm text-slate-500">{snapshot.entries.length} roster cells · {snapshot.metrics.error_count} hard errors · {snapshot.metrics.warning_count} warnings</p><p className="mt-1 text-sm">{changed} cell changes from the compared snapshot.</p>{roster.role === "OPS_MANAGER" && <button disabled={roster.busy} onClick={() => void roster.restoreVersion(snapshot)} className="mt-3 rounded-lg bg-ink px-3 py-2 text-sm text-white disabled:opacity-50">Restore as draft</button>}</article>;
      })}
    </section>
    <section className="rounded-2xl border border-emerald-950/10 bg-white p-5"><h3 className="font-semibold">Change log</h3><div className="mt-3 space-y-2">{roster.changelog.map((item) => <article key={item.id} className="rounded-lg bg-canvas p-3"><p className="text-sm font-medium">{item.action} · {item.actorEmail ?? item.actor} {item.actorMethod ? `· ${item.actorMethod}` : "· legacy entry"}</p><p className="mt-1 text-sm text-slate-600">{item.detail}</p><p className="mt-1 text-xs text-slate-400">{new Date(item.at).toLocaleString()}</p></article>)}{!roster.changelog.length && <p className="text-sm text-slate-500">No changes recorded in this session yet.</p>}</div></section>
  </div>;
}
