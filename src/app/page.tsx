import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { Workspace } from "@/components/workspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const authRequired = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";
  if (authRequired) {
    const session = await auth();
    if (!session?.user) redirect("/login");
  }

  return <Workspace />;
}
