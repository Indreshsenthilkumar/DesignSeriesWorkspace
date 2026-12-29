-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "formSchemaJson" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "NotificationFormResponse" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "answersJson" TEXT NOT NULL DEFAULT '{}',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationFormResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotificationFormResponse_notificationId_submittedAt_idx" ON "NotificationFormResponse"("notificationId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationFormResponse_notificationId_userId_key" ON "NotificationFormResponse"("notificationId", "userId");

-- AddForeignKey
ALTER TABLE "NotificationFormResponse" ADD CONSTRAINT "NotificationFormResponse_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationFormResponse" ADD CONSTRAINT "NotificationFormResponse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

