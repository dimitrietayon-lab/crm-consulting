-- Dauer je Paket: Wert + Einheit (day/week/month), damit der Admin alle
-- Informationen zu einem Paket erfassen kann.

ALTER TABLE "AcquisitionPackageInfo" ADD COLUMN IF NOT EXISTS "duration" INTEGER;
ALTER TABLE "AcquisitionPackageInfo" ADD COLUMN IF NOT EXISTS "durationUnit" TEXT NOT NULL DEFAULT 'day';
