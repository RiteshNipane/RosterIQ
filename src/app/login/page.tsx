import { signIn } from "@/auth";

export default function LoginPage() {
  async function continueWithGoogle() {
    "use server";
    await signIn("google", { redirectTo: "/" });
  }

  return <main className="grid min-h-screen place-items-center bg-canvas p-5 text-ink">
    <section className="w-full max-w-md rounded-2xl border border-emerald-950/10 bg-white p-7 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-moss">RosterIQ</p>
      <h1 className="mt-2 text-2xl font-semibold">Sign in to your roster workspace</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Access is restricted to addresses listed in the deployment’s `AUTH_ALLOWED_EMAILS` setting.</p>
      <form action={continueWithGoogle}><button className="mt-6 w-full rounded-lg bg-ink px-4 py-3 text-sm font-semibold text-white">Continue with Google</button></form>
    </section>
  </main>;
}
