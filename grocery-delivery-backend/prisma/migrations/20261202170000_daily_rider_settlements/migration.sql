CREATE TYPE "DailySettlementStatus" AS ENUM ('SUBMITTED', 'SETTLED');

ALTER TABLE "Order"
ADD COLUMN "issueReportedAt" TIMESTAMP(3),
ADD COLUMN "canceledAt" TIMESTAMP(3);

CREATE TABLE "DeliveryAssignment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unassignedAt" TIMESTAMP(3),

    CONSTRAINT "DeliveryAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DailySettlement" (
    "id" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "reportDate" DATE NOT NULL,
    "codAmount" DECIMAL(12,2) NOT NULL,
    "riderNote" TEXT,
    "status" "DailySettlementStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),
    "settledById" TEXT,

    CONSTRAINT "DailySettlement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeliveryAssignment_riderId_assignedAt_idx" ON "DeliveryAssignment"("riderId", "assignedAt");
CREATE INDEX "DeliveryAssignment_orderId_assignedAt_idx" ON "DeliveryAssignment"("orderId", "assignedAt");
CREATE UNIQUE INDEX "DailySettlement_riderId_reportDate_key" ON "DailySettlement"("riderId", "reportDate");
CREATE INDEX "DailySettlement_status_reportDate_idx" ON "DailySettlement"("status", "reportDate");

ALTER TABLE "DeliveryAssignment"
ADD CONSTRAINT "DeliveryAssignment_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DeliveryAssignment"
ADD CONSTRAINT "DeliveryAssignment_riderId_fkey"
FOREIGN KEY ("riderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DailySettlement"
ADD CONSTRAINT "DailySettlement_riderId_fkey"
FOREIGN KEY ("riderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DailySettlement"
ADD CONSTRAINT "DailySettlement_settledById_fkey"
FOREIGN KEY ("settledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
