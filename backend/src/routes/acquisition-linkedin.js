const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const { validate, sendInvalid } = require('../lib/validate');

const prisma = new PrismaClient();

// Outreach-Status einer LinkedIn-Kontaktanfrage.
const STATUSES = new Set(['gesendet', 'angenommen', 'geantwortet', 'abgelehnt']);
const STATUS_LABEL = {
  gesendet: 'Einladung gesendet',
  angenommen: 'Einladung angenommen',
  geantwortet: 'Antwort erhalten',
  abgelehnt: 'Einladung abgelehnt',
};
const FOLLOWUP_DAYS = 7;

const UPDATE_SCHEMA = {
  status: { type: 'enum', values: STATUSES, nullable: true, label: 'LinkedIn-Status' },
  note: { type: 'string', maxLength: 500, label: 'Notiz' },
};

// GET /api/acquisition-linkedin/summary — Kennzahlen für die Outreach-Seite.
router.get('/summary', async (req, res) => {
  try {
    const rows = await prisma.acquisitionTarget.groupBy({
      by: ['linkedinStatus'],
      _count: { _all: true },
      where: { linkedinStatus: { not: null } },
    });
    const counts = { gesendet: 0, angenommen: 0, geantwortet: 0, abgelehnt: 0 };
    for (const row of rows) {
      if (row.linkedinStatus in counts) counts[row.linkedinStatus] = row._count._all;
    }
    const cutoff = new Date(Date.now() - FOLLOWUP_DAYS * 86400000);
    const followUpDue = await prisma.acquisitionTarget.count({
      where: { linkedinStatus: 'gesendet', linkedinInvitedAt: { lt: cutoff } },
    });
    res.json({ counts, followUpDue, followUpDays: FOLLOWUP_DAYS });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/acquisition-linkedin/:targetId — Status setzen (null = zurücksetzen).
router.put('/:targetId', async (req, res) => {
  try {
    const { value, errors } = validate(req.body || {}, UPDATE_SCHEMA);
    if (sendInvalid(res, errors)) return;
    if (value.status === undefined) {
      return res.status(400).json({ error: 'Status ist erforderlich' });
    }

    const target = await prisma.acquisitionTarget.findUnique({ where: { id: req.params.targetId } });
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' });

    const now = new Date();
    const status = value.status;
    const data = { linkedinStatus: status };
    if (status === null) {
      // Zurücksetzen: Zeitstempel mit entfernen.
      data.linkedinInvitedAt = null;
      data.linkedinRepliedAt = null;
    } else {
      // Sobald eine Anfrage dokumentiert ist, gibt es ein Versanddatum.
      data.linkedinInvitedAt = target.linkedinInvitedAt || now;
      if (status === 'angenommen' || status === 'geantwortet' || status === 'abgelehnt') {
        data.linkedinRepliedAt = now;
      }
    }

    const updated = await prisma.acquisitionTarget.update({
      where: { id: target.id },
      data,
    });

    // Dokumentation im Verlauf (Note, damit eine DSGVO-Kontaktsperre den
    // dokumentierenden Eintrag nicht blockiert).
    if (status && STATUS_LABEL[status]) {
      const summary = `LinkedIn: ${STATUS_LABEL[status]}${value.note ? ` – ${value.note}` : ''}`;
      prisma.activity.create({
        data: {
          type: 'Note',
          date: now,
          summary,
          channel: 'LinkedIn',
          acquisitionTargetId: updated.id,
          createdById: req.user?.id || null,
        },
      }).catch(() => {});
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
