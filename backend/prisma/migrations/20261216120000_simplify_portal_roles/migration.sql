-- Rollenmodell vereinfachen: 8 Rollen → 2 PortalRoles (Berater + Vertrieb)
-- Admin bleibt über User.role='admin' gesteuert, kein eigenes PortalRole nötig.

-- ─── 0. Konflikte bereinigen (falls portal-seed.js schon neue Namen erstellt hat) ──
UPDATE "User" SET "portalRoleId" = NULL
WHERE "portalRoleId" IN (
  SELECT id FROM "PortalRole"
  WHERE name IN ('Berater', 'Vertrieb') AND id NOT IN ('role-berater', 'role-vertrieb')
);
DELETE FROM "PortalRolePermission" WHERE "roleId" IN (
  SELECT id FROM "PortalRole"
  WHERE name IN ('Berater', 'Vertrieb') AND id NOT IN ('role-berater', 'role-vertrieb')
);
DELETE FROM "PortalRole"
WHERE name IN ('Berater', 'Vertrieb') AND id NOT IN ('role-berater', 'role-vertrieb');

-- ─── 1. Neue Rollen mit stabilen IDs anlegen ──────────────────────────────────────
INSERT INTO "PortalRole" (id, name, description, "isSystem", "createdAt", "updatedAt")
VALUES
  ('role-berater',  'Berater',  'Zugriff auf CRM, Mandate und PMO', false, NOW(), NOW()),
  ('role-vertrieb', 'Vertrieb', 'Zugriff auf alle Akquise-Module',  false, NOW(), NOW())
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, "updatedAt" = NOW();

-- ─── 2. Berater: Vollzugriff auf alle Nicht-Akquise-Features ─────────────────────
INSERT INTO "PortalRolePermission" (id, "roleId", "featureId", "canView", "canCreate", "canEdit", "canDelete")
SELECT
  concat('perm-berater-', f.key),
  'role-berater',
  f.id,
  true, true, true, true
FROM "PortalFeature" f
WHERE f.key NOT LIKE 'acquisition\_%'
ON CONFLICT DO NOTHING;

-- ─── 3. Vertrieb: Vollzugriff auf alle Akquise-Features ──────────────────────────
INSERT INTO "PortalRolePermission" (id, "roleId", "featureId", "canView", "canCreate", "canEdit", "canDelete")
SELECT
  concat('perm-vertrieb-', f.key),
  'role-vertrieb',
  f.id,
  true, true, true, true
FROM "PortalFeature" f
WHERE f.key LIKE 'acquisition\_%'
ON CONFLICT DO NOTHING;

-- ─── 4. User-Migration: alte CRM-Rollen → Berater ────────────────────────────────
UPDATE "User" SET "portalRoleId" = 'role-berater', "updatedAt" = NOW()
WHERE "portalRoleId" IN (
  SELECT id FROM "PortalRole"
  WHERE name IN ('Administrator', 'Senior Consultant', 'Consultant', 'Finance Manager', 'Viewer')
);

-- ─── 5. User-Migration: Sprint-Rollen → Vertrieb ─────────────────────────────────
UPDATE "User" SET "portalRoleId" = 'role-vertrieb', "updatedAt" = NOW()
WHERE "portalRoleId" IN ('sprint-role-lead', 'sprint-role-ki', 'sprint-role-sales');

-- ─── 6. Alte Berechtigungen löschen ──────────────────────────────────────────────
DELETE FROM "PortalRolePermission"
WHERE "roleId" NOT IN ('role-berater', 'role-vertrieb');

-- ─── 7. Alte Rollen löschen ──────────────────────────────────────────────────────
DELETE FROM "PortalRole"
WHERE id NOT IN ('role-berater', 'role-vertrieb');
