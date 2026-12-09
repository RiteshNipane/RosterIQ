import { PrismaClient } from "@prisma/client";

const prismaGlobal = globalThis as unknown as { rosterIqPrisma?: PrismaClient };

export const prisma = prismaGlobal.rosterIqPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") prismaGlobal.rosterIqPrisma = prisma;
