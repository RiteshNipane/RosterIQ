import { auth } from "@/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Workspace } from "@/components/workspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const authRequired = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";
  if (authRequired) {
    const [session, cookieStore] = await Promise.all([auth(), cookies()]);
    const hasAuthSessionCookie = cookieStore.getAll().some(({ name }) => /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/.test(name));
    if (!session?.user || !hasAuthSessionCookie) redirect("/login");
  }

  return <Workspace />;
}
