-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'PROCESSING';

-- AlterTable
ALTER TABLE "Advertisement" ADD COLUMN     "imagePublicId" TEXT;
