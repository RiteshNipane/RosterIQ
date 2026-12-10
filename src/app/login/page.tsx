import { signIn } from "@/auth";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;

  async function continueWithGoogle() {
    "use server";
    await signIn("google", { redirectTo: "/" });
  }

  async function signInWithRosterPassword(formData: FormData) {
    "use server";
    try {
      await signIn("credentials", {
        email: String(formData.get("email") ?? "").trim().toLowerCase(),
        password: String(formData.get("password") ?? ""),
        redirectTo: "/"
      });
    } catch (reason) {
      if (reason instanceof AuthError) redirect("/login?error=CredentialsSignin");
      throw reason;
    }
  }

  const errorMessage = error === "CredentialsSignin"
    ? "Roster email or password is incorrect, or this employee account has no password yet. Ask the Ops Manager to set one."
    : error
      ? "That sign-in attempt could not be verified. Start again from this page."
      : "";

  return <main className="grid min-h-screen place-items-center bg-canvas p-5 text-ink">
    <section className="w-full max-w-md rounded-2xl border border-emerald-950/10 bg-white p-7 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">RosterIQ</p>
      <h1 className="mt-2 text-2xl font-semibold">Sign in to your roster workspace</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Employees can use their roster email and a password set by the Ops Manager, or continue with an allowed Google account.</p>
      {errorMessage && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">{errorMessage}</p>}
      <form action={signInWithRosterPassword} className="mt-6 space-y-3">
        <label className="block text-sm font-medium" htmlFor="roster-email">Roster email</label>
        <input id="roster-email" name="email" type="email" autoComplete="username" required className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" placeholder="name@company.com" />
        <label className="block text-sm font-medium" htmlFor="roster-password">Password</label>
        <input id="roster-password" name="password" type="password" autoComplete="current-password" required maxLength={128} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" />
        <button className="w-full rounded-lg bg-ink px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#263c35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">Sign in with email</button>
      </form>
      <div className="my-5 flex items-center gap-3 text-xs text-slate-500"><span className="h-px flex-1 bg-slate-200" /><span>OR</span><span className="h-px flex-1 bg-slate-200" /></div>
      <form action={continueWithGoogle}>
        <button className="flex w-full items-center justify-center gap-3 rounded-lg border border-emerald-800 bg-emerald-800 px-4 py-3 text-sm font-bold text-white shadow-md transition-colors hover:bg-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">
          <span aria-hidden="true" className="grid h-6 w-6 place-items-center rounded-full bg-white text-base font-black text-[#4285f4]">G</span>
          Continue with Google
        </button>
      </form>
      <p className="mt-4 text-xs leading-5 text-slate-500">A roster email ending in `.local` is only a username; it cannot receive mail. Share a temporary password directly and replace placeholder emails with real work addresses when available.</p>
    </section>
  </main>;
}
