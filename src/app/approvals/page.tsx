"use client";

import { useState } from "react";
import { useRoster } from "@/lib/roster-context";

export default function ApprovalsPage() {
  const roster = useRoster();
  const [comment, setComment] = useState("");
  if (!roster.config || !roster.metrics) return <p className="rounded-xl bg-white p-6 text-sm text-slate-600">Loading approvals…</p>;
  const isLead = roster.role === "POD_LEAD";
  const pendingErrors = roster.issues.filter((issue) => issue.severity === "ERROR");
  return <div className="space-y-5">
    <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">Review workflow</p>
      <h2 className="mt-1 text-xl font-semibold">{roster.month} · version {roster.version}</h2>
      <p className="mt-2 text-sm text-slate-600">Status: {roster.status.replaceAll("_", " ")} · {roster.metrics.error_count} hard errors · {roster.metrics.warning_count} warnings.</p>
      {pendingErrors.length > 0 && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
        <p className="font-semibold">Submission and publishing are blocked by {pendingErrors.length} hard errors.</p>
        <ul className="mt-2 list-disc pl-5">{pendingErrors.slice(0, 12).map((issue, index) => <li key={`${issue.code}-${issue.date}-${index}`}>{issue.code} · {issue.date} · {issue.message}</li>)}</ul>
      </div>}
      {roster.role === "OPS_MANAGER" && <button disabled={roster.metrics.error_count > 0 || roster.status === "PUBLISHED" || roster.busy} onClick={() => void roster.submitForApproval()} className="mt-4 rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Submit to pod leads</button>}
    </section>
    <div className="grid gap-4 md:grid-cols-2">
      {roster.pods.map((pod) => {
        const decision = roster.decisions.find((item) => item.pod_id === pod.id);
        const leadName = roster.config?.employees.find((item) => item.id === pod.lead_employee_id)?.name ?? pod.lead_employee_id;
        const enabled = isLead && pod.id === roster.podId && roster.status === "PENDING_APPROVAL" && decision?.status === "PENDING";
        return <section key={pod.id} className="rounded-2xl border border-emerald-950/10 bg-white p-5">
          <div className="flex items-center justify-between"><h3 className="font-semibold">{pod.name}</h3><span className={`rounded-full px-2.5 py-1 text-xs ${decision?.status === "APPROVED" ? "bg-emerald-100 text-emerald-900" : decision?.status === "REJECTED" ? "bg-rose-100 text-rose-900" : "bg-amber-50 text-amber-900"}`}>{decision?.status ?? "PENDING"}</span></div>
          <p className="mt-1 text-xs text-slate-500">Pod lead: {leadName}</p>
          {decision?.comment && <p className="mt-3 rounded-lg bg-canvas p-3 text-sm">{decision.comment}</p>}
          {enabled && <>
            <label className="mt-3 block text-xs text-slate-500">Review comment<input value={comment} onChange={(event) => setComment(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" placeholder="Optional approval note or required changes" /></label>
            <div className="mt-3 flex gap-2"><button onClick={() => { void roster.reviewPod("APPROVED", comment); setComment(""); }} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white">Approve pod</button><button onClick={() => { void roster.reviewPod("REJECTED", comment); setComment(""); }} className="rounded-lg bg-rose-700 px-3 py-2 text-sm font-semibold text-white">Reject with comment</button></div>
          </>}
        </section>;
      })}
    </div>
    {roster.role === "OPS_MANAGER" && <section className="rounded-2xl border border-emerald-950/10 bg-white p-5"><h3 className="font-semibold">Final publish gate</h3><p className="mt-2 text-sm text-slate-600">Every pod must approve the current version. The Python engine rechecks hard errors before publish.</p><button disabled={roster.busy || roster.status !== "PENDING_APPROVAL" || roster.decisions.some((item) => item.status !== "APPROVED")} onClick={() => void roster.publish()} className="mt-4 rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Publish roster</button></section>}
  </div>;
}
