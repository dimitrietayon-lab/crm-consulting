-- Fehlende Migration: TarifGruppe-Tabelle und User.tarifGruppeId-Spalte anlegen.
-- Diese Felder sind im Schema vorhanden aber nie migriert worden.

CREATE TABLE IF NOT EXISTS "TarifGruppe" (
    "id"          TEXT NOT NULL,
    "name"        TEXT NOT NULL,
    "description" TEXT,
    "minSalary"   DOUBLE PRECISION,
    "maxSalary"   DOUBLE PRECISION,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TarifGruppe_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TarifGruppe_name_key" ON "TarifGruppe"("name");

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tarifGruppeId" TEXT;

ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_tarifGruppeId_fkey";
ALTER TABLE "User" ADD CONSTRAINT "User_tarifGruppeId_fkey"
    FOREIGN KEY ("tarifGruppeId") REFERENCES "TarifGruppe"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
