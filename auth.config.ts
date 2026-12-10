import type { NextAuthConfig } from "next-auth";

const authRequired = process.env.AUTH_ENABLED === "true" || process.env.NODE_ENV === "production";

const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    authorized({ auth }) {
      return !authRequired || Boolean(auth?.user);
    }
  }
} satisfies NextAuthConfig;

export default authConfig;
