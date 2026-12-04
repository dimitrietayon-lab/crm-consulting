-- Vordefinierte Umfang-Vorlagen (compact, standard, premium) entfernen.
-- Rollen und Paket-Positionen, die darauf verweisen, werden via FK-Cascade
-- mitgelöscht.

DELETE FROM "AcquisitionPackageInfo"
WHERE "key" IN ('compact', 'standard', 'premium');

-- Gespiegelte Preise in den Akquise-Einstellungen bereinigen (Angebots-Wizard).
UPDATE "AcquisitionSetting" s
SET "packages" = COALESCE(
  (
    SELECT jsonb_agg(elem)
    FROM jsonb_array_elements(s."packages") elem
    WHERE elem->>'key' NOT IN ('compact', 'standard', 'premium')
  ),
  '[]'::jsonb
)
WHERE s."packages" IS NOT NULL
  AND jsonb_typeof(s."packages") = 'array';
