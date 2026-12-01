-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CARD', 'BANK_TRANSFER');

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "accountExpiresAt" TIMESTAMP(3),
ADD COLUMN     "accountName" TEXT,
ADD COLUMN     "accountNumber" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "paymentMethod" "PaymentMethod";
