import type { DefaultSession } from "next-auth";
import type { UserRole } from "@prisma/client";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & { id: string; role: UserRole; employeeId: string | null; actorMethod: "GOOGLE" | "PASSWORD" };
  }

  interface User {
    role: UserRole;
    employeeId: string | null;
    actorMethod?: "GOOGLE" | "PASSWORD";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    rosterRole?: UserRole;
    employeeId?: string | null;
    actorMethod?: "GOOGLE" | "PASSWORD";
  }
}
