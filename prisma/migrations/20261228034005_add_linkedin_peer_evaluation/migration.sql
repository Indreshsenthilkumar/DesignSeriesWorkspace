-- CreateTable
CREATE TABLE "LinkedinPeerConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "postsPerEvaluator" INTEGER NOT NULL DEFAULT 3,
    "eligibleRoles" TEXT NOT NULL DEFAULT '["STUDENT","STUDENT_ADMIN"]',
    "eligibleYears" TEXT NOT NULL DEFAULT '[]',
    "eligibleDomains" TEXT NOT NULL DEFAULT '[]',
    "excludedUserIds" TEXT NOT NULL DEFAULT '[]',
    "criteriaJson" TEXT NOT NULL DEFAULT '[{"id":"content","name":"Content & Relevance","description":"Clarity, originality, and relevance of the post","maxPoints":4},{"id":"technical","name":"Technical / Design Depth","description":"Depth of learning, visuals, or build-in-public insight","maxPoints":3},{"id":"presentation","name":"Formatting & Presentation","description":"Structure, readability, and professional tone","maxPoints":3}]',
    "minPassingScorePct" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "lowScorePenaltyPoints" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "missedEvalPenaltyPoints" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "evalStartOffsetDays" INTEGER NOT NULL DEFAULT 1,
    "evalStartTime" TEXT NOT NULL DEFAULT '09:00',
    "evalEndOffsetDays" INTEGER NOT NULL DEFAULT 6,
    "evalEndTime" TEXT NOT NULL DEFAULT '23:59',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LinkedinPeerConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkedinPeerCycle" (
    "id" TEXT NOT NULL,
    "sourceWeekSunday" TEXT NOT NULL,
    "sourceWeekSaturday" TEXT NOT NULL,
    "evalWeekSunday" TEXT NOT NULL,
    "evalWeekSaturday" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "criteriaSnapshotJson" TEXT NOT NULL DEFAULT '[]',
    "minPassingScorePct" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "lowScorePenaltyPoints" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "missedEvalPenaltyPoints" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkedinPeerCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkedinPeerAssignment" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "evaluatorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "scoresJson" TEXT NOT NULL DEFAULT '{}',
    "totalScore" DOUBLE PRECISION,
    "maxScore" DOUBLE PRECISION,
    "scorePct" DOUBLE PRECISION,
    "feedback" TEXT NOT NULL DEFAULT '',
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkedinPeerAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LinkedinPeerCycle_sourceWeekSunday_key" ON "LinkedinPeerCycle"("sourceWeekSunday");

-- CreateIndex
CREATE INDEX "LinkedinPeerCycle_evalWeekSunday_idx" ON "LinkedinPeerCycle"("evalWeekSunday");

-- CreateIndex
CREATE INDEX "LinkedinPeerCycle_status_deadlineAt_idx" ON "LinkedinPeerCycle"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "LinkedinPeerAssignment_evaluatorId_status_idx" ON "LinkedinPeerAssignment"("evaluatorId", "status");

-- CreateIndex
CREATE INDEX "LinkedinPeerAssignment_postId_idx" ON "LinkedinPeerAssignment"("postId");

-- CreateIndex
CREATE INDEX "LinkedinPeerAssignment_cycleId_status_idx" ON "LinkedinPeerAssignment"("cycleId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LinkedinPeerAssignment_cycleId_postId_evaluatorId_key" ON "LinkedinPeerAssignment"("cycleId", "postId", "evaluatorId");

-- AddForeignKey
ALTER TABLE "LinkedinPeerAssignment" ADD CONSTRAINT "LinkedinPeerAssignment_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "LinkedinPeerCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkedinPeerAssignment" ADD CONSTRAINT "LinkedinPeerAssignment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "LinkedinPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkedinPeerAssignment" ADD CONSTRAINT "LinkedinPeerAssignment_evaluatorId_fkey" FOREIGN KEY ("evaluatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

