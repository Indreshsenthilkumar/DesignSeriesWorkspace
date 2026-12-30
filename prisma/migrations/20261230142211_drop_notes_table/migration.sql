-- DropForeignKey
ALTER TABLE "DaySlotBooking" DROP CONSTRAINT "DaySlotBooking_cancelledById_fkey";

-- DropForeignKey
ALTER TABLE "DaySlotBooking" DROP CONSTRAINT "DaySlotBooking_userId_fkey";

-- DropForeignKey
ALTER TABLE "Note" DROP CONSTRAINT "Note_userId_fkey";

-- DropTable
DROP TABLE "DaySlotBooking";

-- DropTable
DROP TABLE "Note";

