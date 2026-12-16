/**
 * Portal RBAC seed — run with: node prisma/portal-seed.js
 * Creates modules, features, roles, and role-permission mappings.
 */

require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log('Seeding portal RBAC data...');

  // ─── Modules ────────────────────────────────────────────────────────────────
  const moduleData = [
    { key: 'crm',        name: 'CRM',            icon: 'Building2',       color: 'blue',    description: 'Accounts, Kontakte, Aktivitäten & Dokumente', order: 1 },
    { key: 'vertrieb',   name: 'Vertrieb',        icon: 'TrendingUp',      color: 'green',   description: 'Pipeline, Angebote & Verträge', order: 2 },
    { key: 'pmo',        name: 'PMO',             icon: 'Briefcase',       color: 'purple',  description: 'Projekte, Aufgaben & Zeiterfassung', order: 3 },
    { key: 'analyse',    name: 'Analyse',         icon: 'BarChart2',       color: 'orange',  description: 'Netzwerk, Key Accounts, Cross-Selling & Compliance', order: 4 },
    { key: 'ki',         name: 'KI & Insights',   icon: 'Brain',           color: 'pink',    description: 'KI-Opportunities, News-Monitoring & Skill-Matching', order: 5 },
    { key: 'fico',       name: 'Fi & Co',         icon: 'Receipt',         color: 'amber',   description: 'Reisekosten, Rechnungen & Eingangsrechnungen', order: 6 },
    { key: 'personal',        name: 'Personal',        icon: 'Users',           color: 'teal',    description: 'Abwesenheiten, Urlaubsguthaben & Feiertage', order: 7 },
    { key: 'automatisierung', name: 'Automatisierung', icon: 'Zap',             color: 'violet',  description: 'Workflow-Automatisierung & Prozesssteuerung', order: 8 },
  ];

  const modules = {};
  for (const m of moduleData) {
    modules[m.key] = await prisma.portalModule.upsert({
      where: { key: m.key },
      create: m,
      update: { name: m.name, icon: m.icon, color: m.color, description: m.description, order: m.order },
    });
    console.log(`  Module: ${m.name}`);
  }

  // ─── Features ───────────────────────────────────────────────────────────────
  const featureData = [
    // CRM
    { moduleKey: 'crm', key: 'accounts',         name: 'Accounts',          route: '/accounts',         order: 1 },
    { moduleKey: 'crm', key: 'contacts',          name: 'Kontakte',          route: '/contacts',         order: 2 },
    { moduleKey: 'crm', key: 'activities',        name: 'Aktivitäten',       route: '/activities',       order: 3 },
    { moduleKey: 'crm', key: 'documents',         name: 'Dokumente',         route: '/documents',        order: 4 },
    // Vertrieb
    { moduleKey: 'vertrieb', key: 'pipeline',     name: 'Pipeline',          route: '/pipeline',         order: 1 },
    { moduleKey: 'vertrieb', key: 'proposals',    name: 'Angebote',          route: '/proposals',        order: 2 },
    { moduleKey: 'vertrieb', key: 'contracts',    name: 'Verträge',          route: '/contracts',        order: 3 },
    // PMO
    { moduleKey: 'pmo', key: 'projects',          name: 'Projekte',          route: '/projects',         order: 1 },
    { moduleKey: 'pmo', key: 'tasks',             name: 'Aufgaben',          route: '/tasks',            order: 2 },
    { moduleKey: 'pmo', key: 'timesheets',        name: 'Zeiterfassung',     route: '/timesheets',       order: 3 },
    // Analyse
    { moduleKey: 'analyse', key: 'network',       name: 'Netzwerk',          route: '/network',          order: 1 },
    { moduleKey: 'analyse', key: 'key_accounts',  name: 'Key Accounts',      route: '/key-accounts',     order: 2 },
    { moduleKey: 'analyse', key: 'cross_selling', name: 'Cross-Selling',     route: '/cross-selling',    order: 3 },
    { moduleKey: 'analyse', key: 'compliance',    name: 'Compliance',        route: '/compliance',       order: 4 },
    // KI
    { moduleKey: 'ki', key: 'ai_opportunities',   name: 'KI-Opportunities',  route: '/ai-opportunities', order: 1 },
    { moduleKey: 'ki', key: 'news_monitoring',    name: 'News Monitoring',   route: '/news',             order: 2 },
    { moduleKey: 'ki', key: 'skills',             name: 'Skill-Matching',    route: '/skills',           order: 3 },
    { moduleKey: 'ki', key: 'satisfaction',       name: 'Zufriedenheit',     route: '/satisfaction',     order: 4 },
    // Fi & Co
    { moduleKey: 'fico', key: 'expenses',         name: 'Reisekosten',       route: '/expenses',         order: 1 },
    { moduleKey: 'fico', key: 'invoices',         name: 'Ausgangsrechnungen',route: '/invoices',         order: 2 },
    { moduleKey: 'fico', key: 'incoming_invoices',name: 'Eingangsrechnungen',route: '/incoming-invoices',order: 3 },
    // Personal
    { moduleKey: 'personal',        key: 'leave',      name: 'Abwesenheiten', route: '/leave',      order: 1 },
    // Automatisierung
    { moduleKey: 'automatisierung', key: 'workflows',   name: 'Workflows',     route: '/workflows',  order: 1 },
  ];

  const features = {};
  for (const f of featureData) {
    const { moduleKey, ...data } = f;
    features[f.key] = await prisma.portalFeature.upsert({
      where: { key: f.key },
      create: { ...data, moduleId: modules[moduleKey].id },
      update: { name: data.name, route: data.route, order: data.order },
    });
  }
  console.log(`  Created/updated ${featureData.length} features`);

  // ─── Roles (vereinfacht: Berater + Vertrieb) ────────────────────────────────
  const roleData = [
    { id: 'role-berater',  name: 'Berater',  description: 'Zugriff auf CRM, Mandate und PMO' },
    { id: 'role-vertrieb', name: 'Vertrieb', description: 'Zugriff auf alle Akquise-Module' },
  ];

  const roles = {};
  for (const r of roleData) {
    roles[r.name] = await prisma.portalRole.upsert({
      where: { id: r.id },
      create: r,
      update: { name: r.name, description: r.description },
    });
    console.log(`  Role: ${r.name}`);
  }

  // ─── Role Permissions ────────────────────────────────────────────────────────

  // Berater: Vollzugriff auf alle Standard-Features (nicht Akquise)
  {
    const roleId = roles['Berater'].id;
    await prisma.portalRolePermission.deleteMany({ where: { roleId } });
    const standardFeatures = Object.values(features);
    if (standardFeatures.length > 0) {
      await prisma.portalRolePermission.createMany({
        data: standardFeatures.map((f) => ({
          roleId,
          featureId: f.id,
          canView: true, canCreate: true, canEdit: true, canDelete: true,
        })),
      });
    }
    console.log(`  Berater permissions: ${standardFeatures.length} features`);
  }

  // Vertrieb: Vollzugriff auf alle Akquise-Features (via Migrationen angelegt)
  {
    const roleId = roles['Vertrieb'].id;
    await prisma.portalRolePermission.deleteMany({ where: { roleId } });
    const acqFeatures = await prisma.portalFeature.findMany({
      where: { key: { startsWith: 'acquisition_' } },
    });
    if (acqFeatures.length > 0) {
      await prisma.portalRolePermission.createMany({
        data: acqFeatures.map((f) => ({
          roleId,
          featureId: f.id,
          canView: true, canCreate: true, canEdit: true, canDelete: true,
        })),
      });
    }
    console.log(`  Vertrieb permissions: ${acqFeatures.length} acquisition features`);
  }

  console.log('  Role permissions set');
  console.log('Portal RBAC seed complete!');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
