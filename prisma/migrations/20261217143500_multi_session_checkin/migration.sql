-- Multi-session Check-In / Check-Out migration (additive & backward-compatible)
ALTER TABLE "CheckInRecord"
  ADD COLUMN IF NOT EXISTS "completedSessionCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "hasOpenSession" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isMultiSession" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "CheckInSession" (
  "id" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "sessionNumber" INTEGER NOT NULL,
  "checkInAt" TIMESTAMP(3) NOT NULL,
  "checkOutAt" TIMESTAMP(3),
  "durationMinutes" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "source" TEXT NOT NULL DEFAULT 'QR',
  "checkInQrId" TEXT,
  "checkOutQrId" TEXT,
  "correctionReason" TEXT NOT NULL DEFAULT '',
  "correctedBy" TEXT,
  "correctedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CheckInSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CheckInSession_recordId_sessionNumber_key"
  ON "CheckInSession"("recordId", "sessionNumber");

CREATE INDEX IF NOT EXISTS "CheckInSession_userId_date_idx"
  ON "CheckInSession"("userId", "date");

CREATE INDEX IF NOT EXISTS "CheckInSession_date_idx"
  ON "CheckInSession"("date");

CREATE INDEX IF NOT EXISTS "CheckInSession_status_idx"
  ON "CheckInSession"("status");

DO $$ BEGIN
  ALTER TABLE "CheckInSession"
    ADD CONSTRAINT "CheckInSession_recordId_fkey"
    FOREIGN KEY ("recordId") REFERENCES "CheckInRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CheckInSession"
    ADD CONSTRAINT "CheckInSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CheckInSession"
    ADD CONSTRAINT "CheckInSession_correctedBy_fkey"
    FOREIGN KEY ("correctedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
