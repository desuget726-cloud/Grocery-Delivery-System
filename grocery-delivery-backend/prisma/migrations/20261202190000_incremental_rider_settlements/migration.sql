DROP INDEX IF EXISTS "DailySettlement_riderId_reportDate_key";

ALTER TABLE "DailySettlement"
ADD COLUMN "batchNumber" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "Order"
ADD COLUMN "settlementId" TEXT;

UPDATE "Order" o
SET "settlementId" = s."id"
FROM "DailySettlement" s
WHERE o."settlementId" IS NULL
  AND o."deliveredAt" IS NOT NULL
  AND o."deliveredAt" < s."submittedAt"
  AND o."deliveredAt" >= (
    s."reportDate"::timestamp AT TIME ZONE 'Africa/Addis_Ababa' AT TIME ZONE 'UTC'
  )
  AND o."deliveredAt" < (
    (s."reportDate" + 1)::timestamp AT TIME ZONE 'Africa/Addis_Ababa' AT TIME ZONE 'UTC'
  )
  AND (
    o."riderId" = s."riderId"
    OR EXISTS (
      SELECT 1
      FROM "DeliveryAssignment" a
      WHERE a."orderId" = o."id"
        AND a."riderId" = s."riderId"
        AND a."assignedAt" <= o."deliveredAt"
        AND (a."unassignedAt" IS NULL OR a."unassignedAt" >= o."deliveredAt")
    )
  );

UPDATE "User" u
SET "codCashHeld" = COALESCE((
  SELECT SUM(o."total")
  FROM "Order" o
  LEFT JOIN "DailySettlement" s ON s."id" = o."settlementId"
  WHERE o."riderId" = u."id"
    AND o."paymentMethod" = 'COD'
    AND o."orderStatus" = 'DELIVERED'
    AND (o."settlementId" IS NULL OR s."status" <> 'SETTLED')
), 0)
WHERE u."role" = 'DELIVERY';

CREATE UNIQUE INDEX "DailySettlement_riderId_reportDate_batchNumber_key"
ON "DailySettlement"("riderId", "reportDate", "batchNumber");
CREATE INDEX "Order_settlementId_idx" ON "Order"("settlementId");

ALTER TABLE "Order"
ADD CONSTRAINT "Order_settlementId_fkey"
FOREIGN KEY ("settlementId") REFERENCES "DailySettlement"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
