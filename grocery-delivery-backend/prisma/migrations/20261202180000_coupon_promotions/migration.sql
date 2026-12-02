ALTER TABLE "Coupon"
ADD COLUMN "startDate" DATE NOT NULL DEFAULT CURRENT_DATE,
ADD COLUMN "firstOrderOnly" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "expiryDate" TYPE DATE USING "expiryDate"::date;

CREATE TABLE "CouponRedemption" (
    "id" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id")
);

INSERT INTO "CouponRedemption" ("id", "couponId", "orderId", "userId", "discountAmount", "createdAt")
SELECT
    'legacy-' || o."id",
    c."id",
    o."id",
    o."customerId",
    o."discount",
    o."createdAt"
FROM "Order" o
JOIN "Coupon" c ON UPPER(c."code") = UPPER(o."couponCode")
WHERE o."couponCode" IS NOT NULL;

CREATE UNIQUE INDEX "CouponRedemption_orderId_key" ON "CouponRedemption"("orderId");
CREATE INDEX "CouponRedemption_couponId_createdAt_idx" ON "CouponRedemption"("couponId", "createdAt");
CREATE INDEX "CouponRedemption_userId_createdAt_idx" ON "CouponRedemption"("userId", "createdAt");
CREATE INDEX "Coupon_startDate_expiryDate_idx" ON "Coupon"("startDate", "expiryDate");

ALTER TABLE "CouponRedemption"
ADD CONSTRAINT "CouponRedemption_couponId_fkey"
FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "CouponRedemption_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "CouponRedemption_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
