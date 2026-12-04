-- Geführter Akquise-Workflow über die feste App-Pipeline (entkoppelt vom status-Feld).
-- { stage: <stepSlug>, checks: { [status]: { [taskKey]: true } }, values: {} }
ALTER TABLE "AcquisitionTarget" ADD COLUMN IF NOT EXISTS "workflowData" JSONB;
