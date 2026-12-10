import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { UserRole } from "@prisma/client";
import authConfig from "./auth.config";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";

const authRequired = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";
const allowedEmails = new Set((process.env.AUTH_ALLOWED_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean));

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
        if (!email || email.length > 254 || !password || password.length > 128) return null;

        const credential = await prisma.employeeCredential.findFirst({
          where: { employee: { is: { email: { equals: email, mode: "insensitive" }, active: true } } },
          include: {
            employee: {
              select: { id: true, name: true, email: true, isPodLead: true, leadsPod: { select: { id: true } } }
            }
          }
        });
        if (!credential) return null;

        const now = new Date();
        if (credential.lockedUntil && credential.lockedUntil > now) return null;
        if (credential.lockedUntil) {
          await prisma.employeeCredential.update({
            where: { employeeId: credential.employeeId },
            data: { failedAttempts: 0, lockedUntil: null }
          });
        }

        if (!await verifyPassword(password, credential.passwordHash)) {
          const failedAttempts = credential.lockedUntil ? 1 : credential.failedAttempts + 1;
          await prisma.employeeCredential.update({
            where: { employeeId: credential.employeeId },
            data: {
              failedAttempts,
              lockedUntil: failedAttempts >= 8 ? new Date(Date.now() + 15 * 60 * 1000) : null
            }
          });
          return null;
        }

        await prisma.employeeCredential.update({
          where: { employeeId: credential.employeeId },
          data: { failedAttempts: 0, lockedUntil: null }
        });
        const { employee } = credential;
        const role: UserRole = employee.isPodLead || employee.leadsPod.length > 0 ? "POD_LEAD" : "EMPLOYEE";
        return { id: employee.id, name: employee.name, email: employee.email, role, employeeId: employee.id };
      }
    })
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account }) {
      if (account?.provider === "credentials") return Boolean(user.email && user.employeeId);
      const email = user.email?.trim().toLowerCase();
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
        const employee = await prisma.employee.findUnique({ where: { email }, select: { id: true, isPodLead: true, leadsPod: { select: { id: true } } } });
        const role: UserRole = employee?.isPodLead || (employee?.leadsPod.length ?? 0) > 0 ? "POD_LEAD" : "EMPLOYEE";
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
