"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

export function RosterPasswordForm({ initialError = "" }: { initialError?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(initialError);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setMessage("");
    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
        redirectTo: "/"
      });
      if (!result?.ok || result.error) {
        setMessage("Email or password is incorrect. Check both fields and try again.");
        setSubmitting(false);
        return;
      }
      window.location.assign(result.url || "/");
    } catch {
      setMessage("Sign-in could not reach the server. Check your connection and try again.");
      setSubmitting(false);
    }
  }

  return <form onSubmit={submit} className="mt-6 space-y-3">
    <label className="block text-sm font-medium" htmlFor="roster-email">Roster email</label>
    <input id="roster-email" name="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" placeholder="name@company.com" />
    <label className="block text-sm font-medium" htmlFor="roster-password">Password</label>
    <input id="roster-password" name="password" type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" />
    {message && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">{message}</p>}
    <button type="submit" disabled={submitting} className="w-full rounded-lg bg-ink px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#263c35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70">{submitting ? "Signing in…" : "Sign in with email"}</button>
  </form>;
}
