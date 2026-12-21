-- CreateTable
CREATE TABLE IF NOT EXISTS "PSkillImportBatch" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL DEFAULT 'ALL STUDENTS',
    "importedById" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "matchedRows" INTEGER NOT NULL DEFAULT 0,
    "unmatchedRows" INTEGER NOT NULL DEFAULT 0,
    "createdProfiles" INTEGER NOT NULL DEFAULT 0,
    "updatedProfiles" INTEGER NOT NULL DEFAULT 0,
    "totalSkillsImported" INTEGER NOT NULL DEFAULT 0,
    "discrepancyCount" INTEGER NOT NULL DEFAULT 0,
    "summaryJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PSkillImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StudentPSkillProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "importBatchId" TEXT,
    "regNumber" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "mailId" TEXT NOT NULL DEFAULT '',
    "year" TEXT NOT NULL DEFAULT '',
    "department" TEXT NOT NULL DEFAULT '',
    "softwareCount" INTEGER NOT NULL DEFAULT 0,
    "hardwareCount" INTEGER NOT NULL DEFAULT 0,
    "generalCount" INTEGER NOT NULL DEFAULT 0,
    "advancedCount" INTEGER NOT NULL DEFAULT 0,
    "beginnerCount" INTEGER NOT NULL DEFAULT 0,
    "otherCount" INTEGER NOT NULL DEFAULT 0,
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "skillsJson" TEXT NOT NULL DEFAULT '[]',
    "rawRowJson" TEXT NOT NULL DEFAULT '{}',
    "hasDiscrepancy" BOOLEAN NOT NULL DEFAULT false,
    "discrepancyNote" TEXT NOT NULL DEFAULT '',
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentPSkillProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PSkillImportBatch_fileHash_idx" ON "PSkillImportBatch"("fileHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PSkillImportBatch_createdAt_idx" ON "PSkillImportBatch"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StudentPSkillProfile_userId_key" ON "StudentPSkillProfile"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StudentPSkillProfile_regNumber_idx" ON "StudentPSkillProfile"("regNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StudentPSkillProfile_importBatchId_idx" ON "StudentPSkillProfile"("importBatchId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "PSkillImportBatch" ADD CONSTRAINT "PSkillImportBatch_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "StudentPSkillProfile" ADD CONSTRAINT "StudentPSkillProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "StudentPSkillProfile" ADD CONSTRAINT "StudentPSkillProfile_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "PSkillImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
END $$;
