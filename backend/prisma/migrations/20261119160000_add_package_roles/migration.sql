-- Pakete gehören zu einer Dienstleistung. Statt zusätzlicher Leistungen wird
-- je Paket der Bedarf an Berater-Rollen (mit Headcount) konfiguriert.

CREATE TABLE IF NOT EXISTS "AcquisitionPackageRole" (
    "id" TEXT NOT NULL,
    "package" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "label" TEXT,
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcquisitionPackageRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AcquisitionPackageRole_package_role_key"
  ON "AcquisitionPackageRole"("package", "role");

CREATE INDEX IF NOT EXISTS "AcquisitionPackageRole_package_idx"
  ON "AcquisitionPackageRole"("package");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'AcquisitionPackageRole_package_fkey'
      AND table_name = 'AcquisitionPackageRole'
  ) THEN
    ALTER TABLE "AcquisitionPackageRole"
      ADD CONSTRAINT "AcquisitionPackageRole_package_fkey"
      FOREIGN KEY ("package") REFERENCES "AcquisitionPackageInfo"("key")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
