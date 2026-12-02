ALTER TABLE "Order"
ADD COLUMN "deliveryRating" INTEGER,
ADD COLUMN "deliveryRatedAt" TIMESTAMP(3);

ALTER TABLE "Review"
ADD COLUMN "orderItemId" TEXT;

WITH review_order_items AS (
    SELECT
        review."id" AS "reviewId",
        order_item."id" AS "orderItemId",
        ROW_NUMBER() OVER (
            PARTITION BY review."id"
            ORDER BY order_item."id"
        ) AS "itemRank",
        ROW_NUMBER() OVER (
            PARTITION BY order_item."id"
            ORDER BY review."createdAt", review."id"
        ) AS "reviewRank"
    FROM "Review" AS review
    JOIN "Order" AS customer_order
        ON customer_order."orderCode" = review."orderCode"
       AND customer_order."customerId" = review."userId"
    JOIN "OrderItem" AS order_item
        ON order_item."orderId" = customer_order."id"
       AND order_item."productId" = review."productId"
)
UPDATE "Review" AS review
SET "orderItemId" = review_order_items."orderItemId"
FROM review_order_items
WHERE review."id" = review_order_items."reviewId"
  AND review_order_items."itemRank" = 1
  AND review_order_items."reviewRank" = 1;

DROP INDEX "Review_productId_userId_orderCode_key";
CREATE UNIQUE INDEX "Review_orderItemId_key" ON "Review"("orderItemId");

ALTER TABLE "Review"
ADD CONSTRAINT "Review_orderItemId_fkey"
FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
