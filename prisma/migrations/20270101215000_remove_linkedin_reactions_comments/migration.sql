-- DropForeignKey
ALTER TABLE "LinkedinComment" DROP CONSTRAINT IF EXISTS "LinkedinComment_postId_fkey";
ALTER TABLE "LinkedinComment" DROP CONSTRAINT IF EXISTS "LinkedinComment_userId_fkey";
ALTER TABLE "LinkedinReaction" DROP CONSTRAINT IF EXISTS "LinkedinReaction_postId_fkey";
ALTER TABLE "LinkedinReaction" DROP CONSTRAINT IF EXISTS "LinkedinReaction_userId_fkey";

-- AlterTable
ALTER TABLE "LinkedinPost" DROP COLUMN IF EXISTS "comments",
DROP COLUMN IF EXISTS "reactions";

-- DropTable
DROP TABLE IF EXISTS "LinkedinComment";
DROP TABLE IF EXISTS "LinkedinReaction";
