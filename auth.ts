import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { UserRole } from "@prisma/client";
import authConfig from "./auth.config";
import { prisma } from "@/lib/prisma";

const authRequired = process.env.AUTH_ENABLED === "true" || process.env.NODE_ENV === "production";
const allowedEmails = new Set((process.env.AUTH_ALLOWED_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean));

// Production was still sending this mistyped ID. Normalize it until the
// Vercel environment variable is corrected. The client ID is public; its
// matching secret remains in the deployment environment.
const mistypedGoogleClientId = "613752298640-h7b7h2apkbcjn39tvd0das1bbtppd9j4.apps.googleusercontent.com";
const correctGoogleClientId = "613752298640-h7b7h2apkbcjn39tyd0das1bbtppd9j4.apps.googleusercontent.com";
const configuredGoogleClientId = process.env.AUTH_GOOGLE_ID?.trim();
const googleClientId = configuredGoogleClientId === mistypedGoogleClientId
  ? correctGoogleClientId
  : configuredGoogleClientId || correctGoogleClientId;

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  providers: [Google({ clientId: googleClientId, clientSecret: process.env.AUTH_GOOGLE_SECRET })],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user }) {
      const email = user.email?.toLowerCase();
      if (authRequired && (!email || !allowedEmails.has(email))) return false;
      return true;
    },
    async jwt({ token, user }) {
      const email = (user?.email ?? token.email)?.trim().toLowerCase();
      if (!email) return token;
      if (email === process.env.AUTH_OPS_MANAGER_EMAIL?.trim().toLowerCase()) {
        token.rosterRole = "OPS_MANAGER";
        token.employeeId = null;
        if (user) await prisma.user.updateMany({ where: { email }, data: { role: "OPS_MANAGER", employeeId: null } });
        return token;
      }
      if (user) {
        const employee = await prisma.employee.findUnique({ where: { email }, select: { id: true, isPodLead: true } });
        const role: UserRole = employee?.isPodLead ? "POD_LEAD" : "EMPLOYEE";
        await prisma.user.updateMany({ where: { email }, data: { role, employeeId: employee?.id ?? null } });
        token.rosterRole = role;
        token.employeeId = employee?.id ?? null;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        const role = token.rosterRole;
        session.user.role = typeof role === "string" && ["OPS_MANAGER", "POD_LEAD", "EMPLOYEE"].includes(role)
          ? role as UserRole
          : "EMPLOYEE";
        session.user.employeeId = typeof token.employeeId === "string" ? token.employeeId : null;
      }
      return session;
    }
  }
});
