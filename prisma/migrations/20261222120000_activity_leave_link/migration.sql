ALTER TABLE "LeaveRequest" ADD COLUMN IF NOT EXISTS "activityId" TEXT;
CREATE INDEX IF NOT EXISTS "LeaveRequest_activityId_idx" ON "LeaveRequest"("activityId");
