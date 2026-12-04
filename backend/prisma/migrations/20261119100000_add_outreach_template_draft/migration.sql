-- Outreach-Vorlagen: KI-generierte Entwürfe getrennt von freigegebenen Vorlagen.
-- isDraft = true -> Entwurf (nicht in der aktiven Vorlagenauswahl, Freigabe-Flow).
ALTER TABLE "AcquisitionOutreachTemplate"
  ADD COLUMN IF NOT EXISTS "isDraft" BOOLEAN NOT NULL DEFAULT false;
