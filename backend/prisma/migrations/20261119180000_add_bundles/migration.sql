-- Paket (dienstleistungsübergreifend): kombiniert mehrere Leistungen, je mit
-- einem gewählten Umfang (Umfang-Vorlage = AcquisitionPackageInfo).

CREATE TABLE IF NOT EXISTS "AcquisitionBundle" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcquisitionBundle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AcquisitionBundle_key_key" ON "AcquisitionBundle"("key");

CREATE TABLE IF NOT EXISTS "AcquisitionBundleItem" (
    "id" TEXT NOT NULL,
    "bundle" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "umfangKey" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcquisitionBundleItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AcquisitionBundleItem_bundle_serviceId_umfangKey_key"
  ON "AcquisitionBundleItem"("bundle", "serviceId", "umfangKey");
CREATE INDEX IF NOT EXISTS "AcquisitionBundleItem_bundle_idx"
  ON "AcquisitionBundleItem"("bundle");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'AcquisitionBundleItem_bundle_fkey'
      AND table_name = 'AcquisitionBundleItem'
  ) THEN
    ALTER TABLE "AcquisitionBundleItem"
      ADD CONSTRAINT "AcquisitionBundleItem_bundle_fkey"
      FOREIGN KEY ("bundle") REFERENCES "AcquisitionBundle"("key")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'AcquisitionBundleItem_serviceId_fkey'
      AND table_name = 'AcquisitionBundleItem'
  ) THEN
    ALTER TABLE "AcquisitionBundleItem"
      ADD CONSTRAINT "AcquisitionBundleItem_serviceId_fkey"
      FOREIGN KEY ("serviceId") REFERENCES "ServiceCatalog"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'AcquisitionBundleItem_umfangKey_fkey'
      AND table_name = 'AcquisitionBundleItem'
  ) THEN
    ALTER TABLE "AcquisitionBundleItem"
      ADD CONSTRAINT "AcquisitionBundleItem_umfangKey_fkey"
      FOREIGN KEY ("umfangKey") REFERENCES "AcquisitionPackageInfo"("key")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
