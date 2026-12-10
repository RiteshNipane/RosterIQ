import type { DefaultSession } from "next-auth";
import type { UserRole } from "@prisma/client";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & { role: UserRole; employeeId: string | null };
  }

  interface User {
    role: UserRole;
    employeeId: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    rosterRole?: UserRole;
    employeeId?: string | null;
  }
}
