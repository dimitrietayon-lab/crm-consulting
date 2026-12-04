-- LinkedIn-Outreach-Tracking am Zielkunden.
-- linkedinStatus: gesendet | angenommen | geantwortet | abgelehnt (nullable = noch nicht kontaktiert)
ALTER TABLE "AcquisitionTarget"
  ADD COLUMN IF NOT EXISTS "linkedinStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "linkedinInvitedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "linkedinRepliedAt" TIMESTAMP(3);
