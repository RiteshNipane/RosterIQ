CREATE TYPE "LoginMethod" AS ENUM ('GOOGLE', 'PASSWORD');

CREATE TABLE "LoginEvent" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "method" "LoginMethod" NOT NULL,
    "success" BOOLEAN NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT,

    CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LoginEvent_at_idx" ON "LoginEvent"("at");
CREATE INDEX "LoginEvent_email_at_idx" ON "LoginEvent"("email", "at");

CREATE TABLE "RosterApproval" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "podId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "actorMethod" "LoginMethod" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RosterApproval_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RosterApproval_month_version_podId_at_idx" ON "RosterApproval"("month", "version", "podId", "at");
CREATE INDEX "RosterApproval_at_idx" ON "RosterApproval"("at");

CREATE TABLE "NotificationRead" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationRead_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationRead_userId_noticeId_key" ON "NotificationRead"("userId", "noticeId");
CREATE INDEX "NotificationRead_userId_readAt_idx" ON "NotificationRead"("userId", "readAt");

-- The app has always used RosterWorkspaceState.changelog instead. Diagnosis confirmed this table is empty.
DROP TABLE "ChangeLog";
