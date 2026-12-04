-- Pakete gehören zu einer Dienstleistung: Pakete werden ab jetzt ausgehend
-- von einer gewählten Dienstleistung (ServiceCatalog) definiert.

ALTER TABLE "AcquisitionPackageInfo" ADD COLUMN IF NOT EXISTS "serviceId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'AcquisitionPackageInfo_serviceId_fkey'
      AND table_name = 'AcquisitionPackageInfo'
  ) THEN
    ALTER TABLE "AcquisitionPackageInfo"
      ADD CONSTRAINT "AcquisitionPackageInfo_serviceId_fkey"
      FOREIGN KEY ("serviceId") REFERENCES "ServiceCatalog"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "AcquisitionPackageInfo_serviceId_idx"
  ON "AcquisitionPackageInfo"("serviceId");
