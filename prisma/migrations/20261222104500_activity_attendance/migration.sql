-- Independent Activity Attendance Management System
-- 100% isolated from Regular Attendance (CheckInRecord / CheckInSession / CheckInQrSession)

CREATE TABLE IF NOT EXISTS "Activity" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "activityType" TEXT NOT NULL DEFAULT 'EXTRA_CLASS',
    "date" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'OFFLINE',
    "location" TEXT NOT NULL DEFAULT '',
    "targetType" TEXT NOT NULL DEFAULT 'CUSTOM',
    "targetYearsJson" TEXT NOT NULL DEFAULT '[]',
    "targetDepartmentsJson" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "startOtpGraceMinutes" INTEGER NOT NULL DEFAULT 15,
    "endOtpGraceMinutes" INTEGER NOT NULL DEFAULT 15,
    "requireBothOtps" BOOLEAN NOT NULL DEFAULT true,
    "allowLateStart" BOOLEAN NOT NULL DEFAULT false,
    "rewardDeductionPoints" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rewardDeductionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "cancelledReason" TEXT NOT NULL DEFAULT '',
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ActivityAssignment" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ActivityOtp" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "codeDisplay" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "expiredAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityOtp_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ActivityAttendance" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "startOtpId" TEXT,
    "endOtpId" TEXT,
    "isLateStart" BOOLEAN NOT NULL DEFAULT false,
    "failedStartAttempts" INTEGER NOT NULL DEFAULT 0,
    "failedEndAttempts" INTEGER NOT NULL DEFAULT 0,
    "lastFailedAttemptAt" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),
    "markedByAdmin" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActivityAttendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ActivityLeave" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "leaveType" TEXT NOT NULL DEFAULT 'EVENING_CLASS_LEAVE',
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActivityLeave_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ActivityRewardTransaction" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ruleCode" TEXT NOT NULL DEFAULT 'ACTIVITY_MISSED',
    "pointsDelta" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'APPLIED',
    "reason" TEXT NOT NULL DEFAULT '',
    "waivedById" TEXT,
    "waivedAt" TIMESTAMP(3),
    "waiveReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActivityRewardTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Activity_date_idx" ON "Activity"("date");
CREATE INDEX IF NOT EXISTS "Activity_status_idx" ON "Activity"("status");
CREATE INDEX IF NOT EXISTS "Activity_createdById_idx" ON "Activity"("createdById");

CREATE UNIQUE INDEX IF NOT EXISTS "ActivityAssignment_activityId_userId_key" ON "ActivityAssignment"("activityId", "userId");
CREATE INDEX IF NOT EXISTS "ActivityAssignment_userId_idx" ON "ActivityAssignment"("userId");
CREATE INDEX IF NOT EXISTS "ActivityAssignment_activityId_idx" ON "ActivityAssignment"("activityId");

CREATE INDEX IF NOT EXISTS "ActivityOtp_activityId_kind_isActive_idx" ON "ActivityOtp"("activityId", "kind", "isActive");

CREATE UNIQUE INDEX IF NOT EXISTS "ActivityAttendance_activityId_userId_key" ON "ActivityAttendance"("activityId", "userId");
CREATE INDEX IF NOT EXISTS "ActivityAttendance_userId_idx" ON "ActivityAttendance"("userId");
CREATE INDEX IF NOT EXISTS "ActivityAttendance_activityId_idx" ON "ActivityAttendance"("activityId");

CREATE UNIQUE INDEX IF NOT EXISTS "ActivityLeave_activityId_userId_key" ON "ActivityLeave"("activityId", "userId");
CREATE INDEX IF NOT EXISTS "ActivityLeave_status_idx" ON "ActivityLeave"("status");
CREATE INDEX IF NOT EXISTS "ActivityLeave_userId_idx" ON "ActivityLeave"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "ActivityRewardTransaction_activityId_userId_ruleCode_key" ON "ActivityRewardTransaction"("activityId", "userId", "ruleCode");
CREATE INDEX IF NOT EXISTS "ActivityRewardTransaction_userId_idx" ON "ActivityRewardTransaction"("userId");
CREATE INDEX IF NOT EXISTS "ActivityRewardTransaction_activityId_status_idx" ON "ActivityRewardTransaction"("activityId", "status");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Activity_createdById_fkey') THEN
        ALTER TABLE "Activity" ADD CONSTRAINT "Activity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityAssignment_activityId_fkey') THEN
        ALTER TABLE "ActivityAssignment" ADD CONSTRAINT "ActivityAssignment_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityAssignment_userId_fkey') THEN
        ALTER TABLE "ActivityAssignment" ADD CONSTRAINT "ActivityAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityOtp_activityId_fkey') THEN
        ALTER TABLE "ActivityOtp" ADD CONSTRAINT "ActivityOtp_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityOtp_createdById_fkey') THEN
        ALTER TABLE "ActivityOtp" ADD CONSTRAINT "ActivityOtp_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityAttendance_activityId_fkey') THEN
        ALTER TABLE "ActivityAttendance" ADD CONSTRAINT "ActivityAttendance_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityAttendance_userId_fkey') THEN
        ALTER TABLE "ActivityAttendance" ADD CONSTRAINT "ActivityAttendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityLeave_activityId_fkey') THEN
        ALTER TABLE "ActivityLeave" ADD CONSTRAINT "ActivityLeave_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityLeave_userId_fkey') THEN
        ALTER TABLE "ActivityLeave" ADD CONSTRAINT "ActivityLeave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityLeave_reviewedById_fkey') THEN
        ALTER TABLE "ActivityLeave" ADD CONSTRAINT "ActivityLeave_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityRewardTransaction_activityId_fkey') THEN
        ALTER TABLE "ActivityRewardTransaction" ADD CONSTRAINT "ActivityRewardTransaction_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityRewardTransaction_userId_fkey') THEN
        ALTER TABLE "ActivityRewardTransaction" ADD CONSTRAINT "ActivityRewardTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
