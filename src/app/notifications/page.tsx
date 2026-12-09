"use client";

import Link from "next/link";
import { useRoster } from "@/lib/roster-context";

export default function NotificationsPage() {
  const roster = useRoster();
  return <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">Inbox</p><h2 className="mt-1 text-xl font-semibold">Notifications</h2><p className="mt-1 text-sm text-slate-500">In-app events for {roster.actor}.</p></div><button onClick={roster.markAllRead} className="rounded-lg border px-3 py-2 text-sm">Mark all read</button></div>
    <div className="mt-5 space-y-3">{roster.visibleNotices.map((notice) => <article key={notice.id} className={`rounded-xl border p-4 ${notice.read ? "border-emerald-950/10" : "border-moss/40 bg-emerald-50/40"}`}>
      <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{notice.title}</p><p className="mt-1 text-xs text-slate-500">{notice.type.replaceAll("_", " ")} · {new Date(notice.created_at).toLocaleString()}</p></div>{!notice.read && <span className="rounded-full bg-moss px-2 py-1 text-xs text-white">New</span>}</div>
      <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{notice.body}</p><div className="mt-3 flex gap-4 text-sm"><Link className="underline" href={notice.link ?? "/"}>Open related view</Link>{!notice.read && <button onClick={() => roster.markRead(notice.id)} className="underline">Mark read</button>}</div>
    </article>)}
      {!roster.visibleNotices.length && <p className="rounded-xl bg-canvas p-5 text-sm text-slate-600">No notifications yet. Try the What if leave demo or submit a roster for review.</p>}
    </div>
  </section>;
}
