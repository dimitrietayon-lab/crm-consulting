-- Migration: add entraId to User for Microsoft Entra ID login
ALTER TABLE "User" ADD COLUMN "entraId" TEXT;
CREATE UNIQUE INDEX "User_entraId_key" ON "User"("entraId");
