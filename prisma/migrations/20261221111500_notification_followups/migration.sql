-- CreateTable
CREATE TABLE IF NOT EXISTS "NotificationFollowUp" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NotificationFollowUp_notificationId_createdAt_idx" ON "NotificationFollowUp"("notificationId", "createdAt");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "NotificationFollowUp" ADD CONSTRAINT "NotificationFollowUp_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "NotificationFollowUp" ADD CONSTRAINT "NotificationFollowUp_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
END $$;
