import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { UserRole } from "@prisma/client";
import authConfig from "./auth.config";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { recordLoginEvent } from "@/lib/login-events";
import { googleRoleForEmail, isGoogleEmailAllowed, normalizeEmailList, persistGoogleRoleForSignIn } from "@/lib/auth-policy";

const authRequired = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";
const allowedEmails = normalizeEmailList(process.env.AUTH_ALLOWED_EMAILS);
const reviewerEmails = normalizeEmailList(process.env.REVIEWER_EMAILS);
const ownerEmails = normalizeEmailList(process.env.OWNER_EMAILS);
const configuredManagerEmail = process.env.AUTH_OPS_MANAGER_EMAIL?.trim().toLowerCase();

function isManagerEmail(email: string): boolean {
  return googleRoleForEmail(email, "EMPLOYEE", reviewerEmails, ownerEmails, configuredManagerEmail) === "OPS_MANAGER";
}

async function persistGoogleRole(email: string, user: { id?: string; name?: string | null; image?: string | null }, role: UserRole, employeeId: string | null) {
  await persistGoogleRoleForSignIn(email, role, reviewerEmails, ownerEmails, configuredManagerEmail, async (effectiveRole) => {
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (existing) await prisma.user.update({ where: { id: existing.id }, data: { role: effectiveRole, employeeId: effectiveRole === "OPS_MANAGER" ? null : employeeId } });
    else await prisma.user.create({ data: { id: user.id ?? crypto.randomUUID(), name: user.name, image: user.image, email, role: effectiveRole, employeeId: effectiveRole === "OPS_MANAGER" ? null : employeeId } });
  });
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  providers: [
    Google,
    Credentials({
      name: "Roster email and password",
      credentials: {
        email: { label: "Roster email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        const logAttempt = (role: string, success: boolean) => recordLoginEvent({ email, role, method: "PASSWORD", success });
        if (!email || email.length > 254 || !password || password.length > 128) {
          await logAttempt("UNKNOWN", false);
          return null;
        }

        try {
          const opsCredential = await prisma.opsManagerCredential.findUnique({ where: { email } });
          if (opsCredential) {
            const now = new Date();
            if (opsCredential.lockedUntil && opsCredential.lockedUntil > now) {
              await logAttempt("OPS_MANAGER", false);
              return null;
            }
            if (opsCredential.lockedUntil) await prisma.opsManagerCredential.update({ where: { email }, data: { failedAttempts: 0, lockedUntil: null } });
            if (!await verifyPassword(password, opsCredential.passwordHash)) {
              const failedAttempts = opsCredential.lockedUntil ? 1 : opsCredential.failedAttempts + 1;
              await prisma.opsManagerCredential.update({ where: { email }, data: { failedAttempts, lockedUntil: failedAttempts >= 8 ? new Date(Date.now() + 15 * 60 * 1000) : null } });
              await logAttempt("OPS_MANAGER", false);
              return null;
            }
            await prisma.opsManagerCredential.update({ where: { email }, data: { failedAttempts: 0, lockedUntil: null } });
            await logAttempt("OPS_MANAGER", true);
            return { id: `ops:${email}`, name: "RosterIQ Demo Ops Manager", email, role: "OPS_MANAGER", employeeId: null, actorMethod: "PASSWORD" as const };
          }

          const credential = await prisma.employeeCredential.findFirst({
            where: { employee: { is: { email: { equals: email, mode: "insensitive" }, active: true } } },
            include: { employee: { select: { id: true, name: true, email: true, isPodLead: true, leadsPod: { select: { id: true } } } } }
          });
          if (!credential) {
            await logAttempt("UNKNOWN", false);
            return null;
          }
          const now = new Date();
          if (credential.lockedUntil && credential.lockedUntil > now) {
            await logAttempt(credential.employee.isPodLead || credential.employee.leadsPod.length ? "POD_LEAD" : "EMPLOYEE", false);
            return null;
          }
          if (credential.lockedUntil) await prisma.employeeCredential.update({ where: { employeeId: credential.employeeId }, data: { failedAttempts: 0, lockedUntil: null } });
          const { employee } = credential;
          const role: UserRole = employee.isPodLead || employee.leadsPod.length > 0 ? "POD_LEAD" : "EMPLOYEE";
          if (!await verifyPassword(password, credential.passwordHash)) {
            const failedAttempts = credential.lockedUntil ? 1 : credential.failedAttempts + 1;
            await prisma.employeeCredential.update({ where: { employeeId: credential.employeeId }, data: { failedAttempts, lockedUntil: failedAttempts >= 8 ? new Date(Date.now() + 15 * 60 * 1000) : null } });
            await logAttempt(role, false);
            return null;
          }
          await prisma.employeeCredential.update({ where: { employeeId: credential.employeeId }, data: { failedAttempts: 0, lockedUntil: null } });
          await logAttempt(role, true);
          return { id: employee.id, name: employee.name, email: employee.email, role, employeeId: employee.id, actorMethod: "PASSWORD" as const };
        } catch {
          await logAttempt("UNKNOWN", false);
          return null;
        }
      }
    })
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account }) {
      if (account?.provider === "credentials") return Boolean(user.email && (user.employeeId || user.role === "OPS_MANAGER"));
      const email = user.email?.trim().toLowerCase();
      if (!email) {
        await recordLoginEvent({ email: "(missing)", role: "UNKNOWN", method: "GOOGLE", success: false });
        return false;
      }
      if (authRequired && !isGoogleEmailAllowed(email, allowedEmails, reviewerEmails, ownerEmails, configuredManagerEmail)) {
        await recordLoginEvent({ email, role: "UNKNOWN", method: "GOOGLE", success: false });
        return false;
      }
      let role: UserRole = isManagerEmail(email) ? "OPS_MANAGER" : "EMPLOYEE";
      if (role !== "OPS_MANAGER") {
        const employee = await prisma.employee.findFirst({
          where: { email: { equals: email, mode: "insensitive" } },
          select: { id: true, isPodLead: true, leadsPod: { select: { id: true } } }
        });
        const employeeRole: UserRole = employee?.isPodLead || (employee?.leadsPod.length ?? 0) > 0 ? "POD_LEAD" : "EMPLOYEE";
        role = googleRoleForEmail(email, employeeRole, reviewerEmails, ownerEmails, configuredManagerEmail);
      }
      await recordLoginEvent({ email, role, method: "GOOGLE", success: true });
      return true;
    },
    async jwt({ token, user, account }) {
      const email = (user?.email ?? token.email)?.trim().toLowerCase();
      if (account?.provider === "credentials" || user?.actorMethod === "PASSWORD") token.actorMethod = "PASSWORD";
      else if (account?.provider === "google" || user) token.actorMethod = "GOOGLE";
      if (!email) return token;
      if (user?.role === "OPS_MANAGER" || isManagerEmail(email)) {
        token.rosterRole = "OPS_MANAGER";
        token.employeeId = null;
        if (account?.provider === "google" || user?.actorMethod === "GOOGLE") {
          await persistGoogleRole(email, user ?? {}, "OPS_MANAGER", null);
        }
        return token;
      }
      if (user || account?.provider === "google") {
        const employee = await prisma.employee.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, isPodLead: true, leadsPod: { select: { id: true } } } });
        const role: UserRole = employee?.isPodLead || (employee?.leadsPod.length ?? 0) > 0 ? "POD_LEAD" : "EMPLOYEE";
        if (account?.provider === "google" || user?.actorMethod === "GOOGLE") await persistGoogleRole(email, user ?? {}, role, employee?.id ?? null);
        token.rosterRole = role;
        token.employeeId = employee?.id ?? null;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = typeof token.sub === "string" ? token.sub : "";
        session.user.actorMethod = token.actorMethod === "PASSWORD" ? "PASSWORD" : "GOOGLE";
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
