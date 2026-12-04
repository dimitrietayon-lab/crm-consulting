const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const { toText, toInt, toBool } = require('../lib/validate');

const prisma = new PrismaClient();

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return toText(value);
}

function priority(value) {
  return toInt(value, { min: 1, max: 5, defaultValue: 3 });
}

// Umfang-Vorlagen inklusive ihrer Berater-Rollen (mit Umfang)
const PACKAGE_INCLUDE = {
  // Zugehörige Dienstleistung des Umfangs (optional)
  service: { select: { id: true, name: true } },
  roles: { orderBy: { role: 'asc' } },
};

// Pakete inklusive ihrer Positionen (Leistung + gewählter Umfang)
const BUNDLE_INCLUDE = {
  items: {
    include: {
      service: { select: { id: true, name: true, unit: true } },
      umfang: { select: { id: true, key: true, label: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
};

function loadPackages() {
  return prisma.acquisitionPackageInfo.findMany({ include: PACKAGE_INCLUDE, orderBy: { price: 'asc' } });
}

function loadBundles() {
  return prisma.acquisitionBundle.findMany({ include: BUNDLE_INCLUDE, orderBy: { label: 'asc' } });
}

// GET /api/acquisition-market — komplette Marktkonfiguration
router.get('/', async (req, res) => {
  try {
    const [regions, wzMappings, packages, segments, bundles] = await Promise.all([
      prisma.acquisitionRegion.findMany({ orderBy: [{ priority: 'asc' }, { bundesland: 'asc' }] }),
      prisma.acquisitionWzMapping.findMany({ orderBy: [{ priority: 'asc' }, { wzCode: 'asc' }] }),
      loadPackages(),
      prisma.acquisitionSegment.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      loadBundles(),
    ]);
    res.json({ regions, wzMappings, packages, segments, bundles });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/acquisition-market/regions — Bundesländer-Priorisierung ersetzen
router.put('/regions', async (req, res) => {
  try {
    const rows = asArray(req.body?.regions);
    const byName = new Map();
    for (const r of rows) {
      const bundesland = text(r.bundesland);
      if (!bundesland) continue;
      byName.set(bundesland, {
        bundesland,
        priority: priority(r.priority),
        note: text(r.note),
        active: toBool(r.active, { defaultValue: true }),
      });
    }
    if (byName.size === 0) return res.status(400).json({ error: 'Keine gültigen Regionen übergeben' });

    await prisma.$transaction([
      prisma.acquisitionRegion.deleteMany({ where: { bundesland: { notIn: [...byName.keys()] } } }),
      ...Array.from(byName.values()).map((row) =>
        prisma.acquisitionRegion.upsert({
          where: { bundesland: row.bundesland },
          create: row,
          update: row,
        })
      ),
    ]);

    const regions = await prisma.acquisitionRegion.findMany({
      orderBy: [{ priority: 'asc' }, { bundesland: 'asc' }],
    });
    res.json(regions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/acquisition-market/wz-mappings — WZ-Zuordnung ersetzen
router.put('/wz-mappings', async (req, res) => {
  try {
    const rows = asArray(req.body?.wzMappings);
    const byCode = new Map();
    for (const m of rows) {
      const wzCode = text(m.wzCode);
      const segment = text(m.segment);
      if (!wzCode || !segment) continue;
      byCode.set(wzCode, {
        wzCode,
        segment,
        priority: priority(m.priority),
        note: text(m.note),
      });
    }
    if (byCode.size === 0) return res.status(400).json({ error: 'Keine gültigen WZ-Zuordnungen übergeben' });

    await prisma.$transaction([
      prisma.acquisitionWzMapping.deleteMany({ where: { wzCode: { notIn: [...byCode.keys()] } } }),
      ...Array.from(byCode.values()).map((row) =>
        prisma.acquisitionWzMapping.upsert({
          where: { wzCode: row.wzCode },
          create: row,
          update: row,
        })
      ),
    ]);

    const wzMappings = await prisma.acquisitionWzMapping.findMany({
      orderBy: [{ priority: 'asc' }, { wzCode: 'asc' }],
    });
    res.json(wzMappings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/acquisition-market/packages — Pakete inkl. Leistungen ersetzen
router.put('/packages', async (req, res) => {
  try {
    const rows = asArray(req.body?.packages);
    const byKey = new Map();
    for (const p of rows) {
      const key = text(p.key);
      const label = text(p.label);
      if (!key || !label) continue;
      const price = Number(p.price);

      // Berater-Rollen mit Umfang (Headcount) – Dubletten werden zusammengefasst
      const roles = [];
      const seenRoles = new Set();
      for (const r of asArray(p.roles)) {
        const role = text(r?.role || r?.key);
        if (!role || seenRoles.has(role)) continue;
        seenRoles.add(role);
        roles.push({
          role,
          label: text(r?.label) || null,
          headcount: Math.max(1, toInt(r?.headcount, { defaultValue: 1 })),
        });
      }

      const rawDuration = toInt(p.duration, { defaultValue: null });
      const durationUnit = ['day', 'week', 'month'].includes(text(p.durationUnit))
        ? text(p.durationUnit)
        : 'day';

      byKey.set(key, {
        key,
        label,
        price: Number.isFinite(price) ? price : 0,
        description: text(p.description),
        active: toBool(p.active, { defaultValue: true }),
        duration: rawDuration != null && rawDuration > 0 ? rawDuration : null,
        durationUnit,
        serviceId: text(p.serviceId) || null,
        roles,
      });
    }
    if (byKey.size === 0) return res.status(400).json({ error: 'Keine gültigen Pakete übergeben' });

    const keys = [...byKey.keys()];
    await prisma.$transaction(async (tx) => {
      // Entfernte Umfang-Vorlagen löschen (Rollen via FK-Cascade)
      await tx.acquisitionPackageInfo.deleteMany({ where: { key: { notIn: keys } } });

      for (const row of byKey.values()) {
        const { roles, ...info } = row;
        await tx.acquisitionPackageInfo.upsert({
          where: { key: row.key },
          create: info,
          update: info,
        });

        const roleKeys = roles.map((r) => r.role);
        await tx.acquisitionPackageRole.deleteMany({
          where: { package: row.key, role: { notIn: roleKeys } },
        });
        for (const r of roles) {
          await tx.acquisitionPackageRole.upsert({
            where: { package_role: { package: row.key, role: r.role } },
            create: { package: row.key, role: r.role, label: r.label, headcount: r.headcount },
            update: { label: r.label, headcount: r.headcount },
          });
        }
      }
    });

    res.json(await loadPackages());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/acquisition-market/bundles — Pakete (Leistungen + Umfang) ersetzen
router.put('/bundles', async (req, res) => {
  try {
    const rows = asArray(req.body?.bundles);
    const byKey = new Map();
    for (const b of rows) {
      const key = text(b.key);
      const label = text(b.label);
      if (!key || !label) continue;

      // Positionen: Leistung + gewählter Umfang, Dubletten zusammengefasst
      const items = [];
      const seenItems = new Set();
      for (const item of asArray(b.items)) {
        const serviceId = text(item?.serviceId);
        const umfangKey = text(item?.umfangKey);
        if (!serviceId || !umfangKey) continue;
        const dedupeKey = `${serviceId}::${umfangKey}`;
        if (seenItems.has(dedupeKey)) continue;
        seenItems.add(dedupeKey);
        items.push({
          serviceId,
          umfangKey,
          quantity: Math.max(1, toInt(item?.quantity, { defaultValue: 1 })),
        });
      }

      byKey.set(key, {
        key,
        label,
        description: text(b.description),
        active: toBool(b.active, { defaultValue: true }),
        items,
      });
    }
    if (byKey.size === 0) return res.status(400).json({ error: 'Keine gültigen Pakete übergeben' });

    const keys = [...byKey.keys()];
    await prisma.$transaction(async (tx) => {
      // Entfernte Pakete löschen (Positionen via FK-Cascade)
      await tx.acquisitionBundle.deleteMany({ where: { key: { notIn: keys } } });

      for (const row of byKey.values()) {
        const { items, ...info } = row;
        await tx.acquisitionBundle.upsert({
          where: { key: row.key },
          create: info,
          update: info,
        });

        const itemKeys = items.map((i) => `${i.serviceId}::${i.umfangKey}`);
        const existing = await tx.acquisitionBundleItem.findMany({
          where: { bundle: row.key },
          select: { id: true, serviceId: true, umfangKey: true },
        });
        const staleIds = existing
          .filter((e) => !itemKeys.includes(`${e.serviceId}::${e.umfangKey}`))
          .map((e) => e.id);
        if (staleIds.length) {
          await tx.acquisitionBundleItem.deleteMany({ where: { id: { in: staleIds } } });
        }
        for (const item of items) {
          await tx.acquisitionBundleItem.upsert({
            where: {
              bundle_serviceId_umfangKey: {
                bundle: row.key,
                serviceId: item.serviceId,
                umfangKey: item.umfangKey,
              },
            },
            create: {
              bundle: row.key,
              serviceId: item.serviceId,
              umfangKey: item.umfangKey,
              quantity: item.quantity,
            },
            update: { quantity: item.quantity },
          });
        }
      }
    });

    res.json(await loadBundles());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/acquisition-market/segments — Segmente ersetzen
router.put('/segments', async (req, res) => {
  try {
    const names = asArray(req.body?.segments)
      .map((s) => (typeof s === 'string' ? s : s?.name))
      .map(text)
      .filter(Boolean);
    const unique = [...new Set(names)];
    if (unique.length === 0) return res.status(400).json({ error: 'Keine gültigen Segmente übergeben' });

    await prisma.$transaction([
      prisma.acquisitionSegment.deleteMany({ where: { name: { notIn: unique } } }),
      ...unique.map((name, index) =>
        prisma.acquisitionSegment.upsert({
          where: { name },
          create: { name, sortOrder: index + 1 },
          update: { sortOrder: index + 1 },
        })
      ),
    ]);

    const segments = await prisma.acquisitionSegment.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    res.json(segments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
