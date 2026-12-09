"use client";

import { useEffect, useState } from "react";

type Metrics = {
  coverage_pct: number;
  error_count: number;
  warning_count: number;
  fairness_score: number;
  preference_satisfaction_pct: number;
};
type Issue = { code: string; severity: string; date: string; message: string; why: string; process_id?: string };
type EnginePayload = {
  month: string;
  brands: Array<{ id: string; name: string }>;
  config: Record<string, unknown>;
  generated: { entries: unknown[]; issues: Issue[]; metrics: Metrics; trace: string[] };
};

const engineUrl = process.env.NEXT_PUBLIC_ROSTERIQ_ENGINE_URL ?? "http://127.0.0.1:8000";

export default function Home() {
  const [demo, setDemo] = useState<EnginePayload | null>(null);
  const [status, setStatus] = useState("Connecting to Python engine…");
  const [busy, setBusy] = useState(false);

  async function loadDemo() {
    setBusy(true);
    try {
      const response = await fetch(`${engineUrl}/demo`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Engine returned ${response.status}`);
      const payload = await response.json() as EnginePayload;
      setDemo(payload);
      setStatus("Python engine connected");
    } catch {
      setStatus("Python engine is offline. Start it with python -m engine.server.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    if (!demo) return;
    setBusy(true);
    try {
      const response = await fetch(`${engineUrl}/roster/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: demo.config })
      });
      if (!response.ok) throw new Error(`Engine returned ${response.status}`);
      const result = await response.json() as EnginePayload["generated"];
      setDemo({ ...demo, generated: result });
      setStatus("Roster regenerated and validated by Python");
    } catch {
      setStatus("The engine could not regenerate this roster.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void loadDemo(); }, []);

  const metrics = demo?.generated.metrics;
  const cards = [
    ["Coverage met", metrics ? `${metrics.coverage_pct}%` : "—", "required process-days satisfied"],
    ["Hard errors", metrics ? String(metrics.error_count) : "—", "publish is blocked while errors remain"],
    ["Fairness", metrics ? `${metrics.fairness_score}/100` : "—", "weekend and holiday duty balance"],
    ["Preferences", metrics ? `${metrics.preference_satisfaction_pct}%` : "—", "soft preferences satisfied"]
  ];

  return (
    <main className="min-h-screen bg-canvas text-ink">
      <aside className="fixed inset-y-0 left-0 hidden w-60 border-r border-emerald-950/10 bg-white px-5 py-7 lg:block">
        <div className="text-xl font-bold tracking-tight">RosterIQ <span className="text-moss">●</span></div>
        <p className="mb-8 mt-2 text-xs text-slate-500">OPS CONTROL ROOM</p>
        <nav className="space-y-2 text-sm">
          <div className="rounded-xl bg-emerald-50 px-4 py-3 font-semibold text-emerald-900">Roster workspace</div>
          <div className="px-4 py-3 text-slate-500">Team setup</div>
          <div className="px-4 py-3 text-slate-500">Approvals</div>
          <div className="px-4 py-3 text-slate-500">Notifications</div>
          <div className="px-4 py-3 text-slate-500">Versions and audit</div>
        </nav>
        <div className="absolute bottom-6 left-5 right-5 rounded-xl bg-canvas p-4 text-xs text-slate-600">
          <p className="font-semibold text-ink">Engine status</p>
          <p className="mt-2 leading-relaxed">{status}</p>
        </div>
      </aside>
      <section className="px-5 py-6 md:px-9 lg:ml-60 lg:px-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-950/10 pb-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">Roster workspace</p>
            <h1 className="mt-1 text-2xl font-semibold">Monthly coverage plan</h1>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">{demo?.month ?? "January 2027"}</span>
            <span className="rounded-full bg-emerald-100 px-3 py-2 text-emerald-900">Draft · v1</span>
            <button aria-label="Notifications" className="rounded-full border border-emerald-950/10 bg-white px-3 py-2">♧ <span className="ml-1">0</span></button>
            <select aria-label="Role switcher" className="rounded-lg border border-emerald-950/10 bg-white px-3 py-2">
              <option>Ops Manager</option><option>Pod Lead</option><option>Employee</option>
            </select>
          </div>
        </header>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">January 2027 roster health</h2>
            <p className="mt-1 text-sm text-slate-500">Python engine · deterministic generation · separate validator</p>
          </div>
          <button onClick={() => void regenerate()} disabled={!demo || busy} className="rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? "Working…" : "Generate and validate"}
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(([label, value, hint]) => <article key={label} className="rounded-2xl border border-emerald-950/10 bg-white p-5 shadow-sm shadow-emerald-950/[0.02]">
            <p className="text-sm text-slate-500">{label}</p><p className="mt-3 text-3xl font-semibold">{value}</p><p className="mt-2 text-xs text-slate-500">{hint}</p>
          </article>)}
        </div>

        <div className="mt-5 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
            <div className="flex items-center justify-between"><h3 className="font-semibold">Team and brand overview</h3><span className="text-xs text-slate-500">Next month · India</span></div>
            <div className="mt-5 grid grid-cols-3 gap-3 text-center">
              {[["34", "employees"], ["4", "pods"], [String(demo?.brands.length ?? "—"), "brands"]].map(([value, label]) => <div key={label} className="rounded-xl bg-canvas p-4"><p className="text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-slate-500">{label}</p></div>)}
            </div>
            <p className="mt-5 text-sm leading-6 text-slate-600">The operating calendar controls when each process needs coverage. Employee weekly offs and approved absences are scheduled separately, then the Python validator checks the result.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Company", "Pod", "Brand", "Process", "Employee"].map((item, index) => <button key={item} className={`rounded-full px-3 py-1.5 text-xs ${index === 0 ? "bg-ink text-white" : "bg-canvas text-slate-600"}`}>{item}</button>)}
            </div>
          </section>
          <section className="rounded-2xl border border-emerald-950/10 bg-white p-5">
            <div className="flex items-center justify-between"><h3 className="font-semibold">Compliance issues</h3><span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800">{metrics?.warning_count ?? 0} warnings</span></div>
            <div className="mt-4 max-h-64 space-y-2 overflow-auto">
              {demo?.generated.issues.slice(0, 8).map((issue, index) => <article key={`${issue.code}-${issue.date}-${index}`} className={`rounded-xl border p-3 ${issue.severity === "ERROR" ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/50"}`}>
                <div className="flex items-center justify-between gap-3"><span className="text-xs font-bold tracking-wide">{issue.code}</span><span className="text-xs text-slate-500">{issue.date}</span></div>
                <p className="mt-1 text-sm">{issue.message}</p><p className="mt-1 text-xs text-slate-500">{issue.why}</p>
              </article>)}
              {!demo?.generated.issues.length && <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">No compliance issues returned by the engine.</p>}
              {!demo && <p className="rounded-xl bg-canvas p-4 text-sm text-slate-600">Start the Python engine to load the demo roster and its validation results.</p>}
            </div>
          </section>
        </div>
        <p className="mt-5 text-xs text-slate-500 lg:hidden">{status}</p>
      </section>
    </main>
  );
}
