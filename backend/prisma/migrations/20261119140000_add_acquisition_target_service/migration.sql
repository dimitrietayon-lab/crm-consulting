-- Dienstleistung am Zielkunden (Auswahl aus dem Dienstkatalog) im Schritt
-- „Angebot in Vorbereitung". Außerdem „KI Readiness Sprint" als Dienst anlegen.

-- ─── 1) Spalte + Fremdschlüssel ──────────────────────────────────────────────
ALTER TABLE "AcquisitionTarget" ADD COLUMN IF NOT EXISTS "serviceId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'AcquisitionTarget_serviceId_fkey'
      AND table_name = 'AcquisitionTarget'
  ) THEN
    ALTER TABLE "AcquisitionTarget"
      ADD CONSTRAINT "AcquisitionTarget_serviceId_fkey"
      FOREIGN KEY ("serviceId") REFERENCES "ServiceCatalog"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "AcquisitionTarget_serviceId_idx" ON "AcquisitionTarget"("serviceId");

-- ─── 2) „KI Readiness Sprint" als Dienstleistung im Katalog ──────────────────
INSERT INTO "ServiceCatalog"
  ("id", "name", "category", "description", "dayRate", "fixedFee", "unit", "createdAt")
SELECT
  'service-ki-readiness-sprint',
  'KI Readiness Sprint',
  'KI & Innovation',
  'KI-Readiness-Sprint – Analyse, Use Cases und Roadmap als Paket.',
  NULL, NULL, 'fixed', CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "ServiceCatalog" WHERE lower("name") = 'ki readiness sprint'
);

-- ─── 3) Schritt „Angebot in Vorbereitung": Feld + Exit-Kriterium ergänzen ────
UPDATE "AcquisitionPipelineStep"
SET
  "requiredFields" = COALESCE("requiredFields", '[]'::jsonb)
    || '[{"payload":"serviceId","label":"Dienstleistung","type":"service","required":true}]'::jsonb,
  "exitCriteria" = COALESCE("exitCriteria", '[]'::jsonb)
    || '[{"k":"service","t":"Dienstleistung ausgewählt","auto":"field:serviceId"}]'::jsonb
WHERE "status" = 'Angebot in Vorbereitung'
  AND NOT (COALESCE("requiredFields", '[]'::jsonb) @> '[{"payload":"serviceId"}]'::jsonb);

-- Schritt-Bibliothek (Template) ebenfalls aktualisieren, falls vorhanden.
UPDATE "AcquisitionStepTemplate"
SET
  "requiredFields" = COALESCE("requiredFields", '[]'::jsonb)
    || '[{"payload":"serviceId","label":"Dienstleistung","type":"service","required":true}]'::jsonb,
  "exitCriteria" = COALESCE("exitCriteria", '[]'::jsonb)
    || '[{"k":"service","t":"Dienstleistung ausgewählt","auto":"field:serviceId"}]'::jsonb
WHERE "key" = 'angebot-in-vorbereitung'
  AND NOT (COALESCE("requiredFields", '[]'::jsonb) @> '[{"payload":"serviceId"}]'::jsonb);

-- ─── 4) Kampagne „KI Readiness Sprint" mit der Dienstleistung verknüpfen ─────
UPDATE "AcquisitionCampaign"
SET "serviceId" = 'service-ki-readiness-sprint'
WHERE "key" = 'ki-readiness' AND "serviceId" IS NULL;
