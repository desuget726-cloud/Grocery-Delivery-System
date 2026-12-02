ALTER TYPE "OrderStatus" ADD VALUE 'PREPARING';

ALTER TABLE "Order"
ADD COLUMN "paidAt" TIMESTAMP(3);

UPDATE "Order" AS orders
SET "paidAt" = COALESCE(
  orders."deliveredAt",
  (
    SELECT MAX(transactions."createdAt")
    FROM "Transaction" AS transactions
    WHERE transactions."orderId" = orders."id"
      AND transactions."status" = 'PAID'
  )
)
WHERE orders."paymentStatus" = 'PAID';
