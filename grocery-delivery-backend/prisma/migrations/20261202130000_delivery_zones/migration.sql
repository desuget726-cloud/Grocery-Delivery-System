CREATE TABLE "DeliveryZone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "deliveryFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeliveryZone_name_key" ON "DeliveryZone"("name");
CREATE INDEX "DeliveryZone_isActive_name_idx" ON "DeliveryZone"("isActive", "name");

INSERT INTO "DeliveryZone" ("id", "name", "deliveryFee", "isActive", "createdAt", "updatedAt")
SELECT
    'legacy-' || md5("StoreSetting"."id" || zone.value::text),
    trim(
        CASE jsonb_typeof(zone.value)
            WHEN 'string' THEN trim(both '"' from zone.value::text)
            ELSE COALESCE(zone.value->>'name', '')
        END
    ),
    CASE
        WHEN COALESCE(zone.value->>'fee', '') ~ '^[0-9]+(\.[0-9]+)?$'
            THEN (zone.value->>'fee')::DECIMAL(12,2)
        ELSE 0
    END,
    CASE
        WHEN zone.value->>'active' IS NULL THEN true
        ELSE lower(zone.value->>'active') IN ('true', '1', 'yes')
    END,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "StoreSetting"
CROSS JOIN LATERAL jsonb_array_elements(
    CASE
        WHEN jsonb_typeof("StoreSetting"."zones") = 'array' THEN "StoreSetting"."zones"
        ELSE '[]'::jsonb
    END
) AS zone(value)
WHERE trim(
    CASE jsonb_typeof(zone.value)
        WHEN 'string' THEN trim(both '"' from zone.value::text)
        ELSE COALESCE(zone.value->>'name', '')
    END
) <> ''
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "DeliveryZone" ("id", "name", "deliveryFee", "isActive", "createdAt", "updatedAt")
VALUES
    ('zone-bole', 'Bole', 40, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('zone-kazanchis', 'Kazanchis', 50, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('zone-cmc', 'CMC', 75, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('zone-piassa', 'Piassa', 50, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('zone-sarbet', 'Sarbet', 45, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

ALTER TABLE "StoreSetting" DROP COLUMN "zones";
