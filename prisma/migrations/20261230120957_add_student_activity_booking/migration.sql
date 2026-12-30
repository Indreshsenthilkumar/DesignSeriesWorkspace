-- CreateTable
CREATE TABLE "StudentActivityBooking" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "fromTime" TEXT NOT NULL,
    "toTime" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "remarks" TEXT NOT NULL DEFAULT '',
    "course" TEXT NOT NULL DEFAULT '',
    "level" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentActivityBooking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentActivityBooking_userId_date_status_idx" ON "StudentActivityBooking"("userId", "date", "status");

-- CreateIndex
CREATE INDEX "StudentActivityBooking_date_status_idx" ON "StudentActivityBooking"("date", "status");

-- CreateIndex
CREATE INDEX "StudentActivityBooking_category_date_idx" ON "StudentActivityBooking"("category", "date");

-- AddForeignKey
ALTER TABLE "StudentActivityBooking" ADD CONSTRAINT "StudentActivityBooking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentActivityBooking" ADD CONSTRAINT "StudentActivityBooking_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

