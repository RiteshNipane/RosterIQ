CREATE TABLE "OpsManagerCredential" (
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpsManagerCredential_pkey" PRIMARY KEY ("email")
);

CREATE INDEX "OpsManagerCredential_lockedUntil_idx" ON "OpsManagerCredential"("lockedUntil");
