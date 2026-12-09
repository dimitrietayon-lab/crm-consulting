/**
 * acquisition-ai.js
 * KI-Unterstützung für die Akquise: Recherche, E-Mail-Entwurf,
 * Zusammenfassung, nächste Schritte, Use Cases und Insights.
 * Nutzt die aktive KI-Verbindung (lib/llm, callActiveLlm).
 */

const express = require('express')
const router = express.Router()
const { PrismaClient } = require('@prisma/client')
const { callActiveLlm } = require('../lib/llm')
const { getPipelineForTarget } = require('../lib/acquisitionPipeline')
const { aggregateFlagSets } = require('../lib/acquisitionStatuses')
const { runResearchAgent } = require('../lib/news-agent')

const prisma = new PrismaClient()

const MAX_CONTEXT_ACTIVITIES = 12

function dateStr(value) {
  if (!value) return '—'
  try { return new Date(value).toISOString().slice(0, 10) } catch { return '—' }
}

function euro(value) {
  if (value === null || value === undefined) return '—'
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(value) || 0)
}

// ISO-/YYYY-MM-DD-Wert → DD.MM.YYYY (für die Prompt-Formulierung).
function deDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(value || '')
}

// Terminvorschlag (YYYY-MM-DDTHH:mm) → „DD.MM.YYYY, HH:mm Uhr".
function slotText(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/)
  if (!m) return String(value || '')
  const d = `${m[3]}.${m[2]}.${m[1]}`
  return m[4] ? `${d}, ${m[4]}:${m[5]} Uhr` : d
}

async function loadTarget(id) {
  return prisma.acquisitionTarget.findUnique({
    where: { id },
    include: {
      contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }], take: 5 },
      activities: { orderBy: { date: 'desc' }, take: MAX_CONTEXT_ACTIVITIES },
      offers: { orderBy: { createdAt: 'desc' }, take: 5 },
    },
  })
}

function buildContext(target) {
  const contacts = (target.contacts || []).map((c) =>
    `- ${c.name}${c.role ? ` (${c.role})` : ''}${c.email ? `, ${c.email}` : ''}`
  )
  const activities = (target.activities || []).map((a) =>
    `- ${dateStr(a.date)} ${a.type}${a.summary ? `: ${String(a.summary).replace(/\s+/g, ' ').slice(0, 240)}` : ''}`
  )
  const offers = (target.offers || []).map((o) =>
    `- ${o.offerNumber}: ${euro(o.value)} · ${o.status}${o.validUntil ? ` · gültig bis ${dateStr(o.validUntil)}` : ''}`
  )
  const step = getPipelineForTarget(target).byStatus.get(target.status)

  return [
    `Unternehmen: ${target.companyName}`,
    `Branche: ${target.segment || '—'}`,
    `Region: ${target.postalCode ? `${target.postalCode} ` : ''}${target.location || '—'}${target.bundesland ? `, ${target.bundesland}` : ''}`,
    `Mitarbeiter: ${target.numberOfEmployees ?? '—'}`,
    `Priorität: ${target.priority || '—'} · Paket: ${target.package || '—'}`,
    `Aktueller Schritt: ${step?.label || target.status}`,
    `Angebotswert: ${euro(target.offerValue)} · Selbsttest-Score: ${target.selfTestScore ?? '—'}`,
    `Ansprechpartner (primär): ${target.contactName || '—'}${target.contactTitle ? `, ${target.contactTitle}` : ''}`,
    target.nextStep ? `Nächster Schritt: ${target.nextStep} (${dateStr(target.nextStepDue)})` : 'Nächster Schritt: —',
    target.firstMeetingDate ? `Vereinbarter Termin (Qualifizierungsgespräch): ${deDate(dateStr(target.firstMeetingDate))}` : 'Vereinbarter Termin (Qualifizierungsgespräch): —',
    target.notes ? `Notizen: ${String(target.notes).replace(/\s+/g, ' ').slice(0, 600)}` : 'Notizen: —',
    contacts.length ? `Kontakte:\n${contacts.join('\n')}` : 'Kontakte: —',
    activities.length ? `Letzte Aktivitäten:\n${activities.join('\n')}` : 'Letzte Aktivitäten: —',
    offers.length ? `Angebote:\n${offers.join('\n')}` : 'Angebote: —',
  ].join('\n')
}

function requireTarget(req, res, next) {
  if (!req.body || typeof req.body.targetId !== 'string' || !req.body.targetId) {
    return res.status(400).json({ error: 'targetId fehlt' })
  }
  next()
}

function fail(res, err) {
  const msg = err?.message || 'KI-Fehler'
  if (/Keine aktive KI-Verbindung/.test(msg)) return res.status(503).json({ error: msg })
  return res.status(502).json({ error: msg })
}

async function generate(res, target, prompt, maxTokens) {
  try {
    const text = (await callActiveLlm(prompt, { maxTokens })).trim()
    return res.json({ text, targetId: target.id, companyName: target.companyName })
  } catch (err) {
    return fail(res, err)
  }
}

// ── Strukturierte KI-Recherche ──────────────────────────────────────────────
function asStr(v) { return v == null ? '' : String(v).trim().slice(0, 600) }
function asList(v, max = 5) {
  if (!Array.isArray(v)) return []
  return v
    .map((x) => asStr(typeof x === 'string' ? x : (x?.text || x?.punkt || x?.rolle || x?.name || '')))
    .filter(Boolean)
    .slice(0, max)
}
function parseJsonObject(text) {
  if (!text) return null
  let t = String(text).trim()
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1].trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start >= 0 && end > start) t = t.slice(start, end + 1)
  try { return JSON.parse(t) } catch { return null }
}
function normalizeResearch(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  return {
    unternehmensprofil: asStr(r.unternehmensprofil || r.kurzbild),
    ansatzpunkte: asList(r.ansatzpunkte),
    hypothesen: asList(r.hypothesen || r.schmerz),
    rollen: asList(r.rollen),
    pruefen: asList(r.pruefen, 6),
    naechsterSchritt: asStr(r.naechsterSchritt),
  }
}
function researchToText(d) {
  const L = []
  if (d.unternehmensprofil) L.push(`Unternehmensprofil: ${d.unternehmensprofil}`)
  if (d.ansatzpunkte.length) L.push(`KI-Ansatzpunkte:\n- ${d.ansatzpunkte.join('\n- ')}`)
  if (d.hypothesen.length) L.push(`Schmerz-Hypothesen:\n- ${d.hypothesen.join('\n- ')}`)
  if (d.rollen.length) L.push(`Entscheider-Rollen:\n- ${d.rollen.join('\n- ')}`)
  if (d.pruefen.length) L.push(`Vor der Ansprache prüfen:\n- ${d.pruefen.join('\n- ')}`)
  if (d.naechsterSchritt) L.push(`Nächster Schritt: ${d.naechsterSchritt}`)
  return L.join('\n\n')
}

// POST /api/acquisition-ai/research
// Agentic Web-Recherche: Der LLM ruft das search_news-Tool mehrfach auf
// (Google News + Bing News RSS, kein API-Key nötig) und liefert anschließend
// strukturiertes JSON (für Übernehmen-Buttons) + lesbaren Text.
router.post('/research', requireTarget, async (req, res) => {
  try {
    const target = await loadTarget(req.body.targetId)
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' })

    // Aktive LLM-Verbindung laden (für den Agent-Loop benötigt)
    const cfg = await prisma.llmConfig.findFirst({ where: { isActive: true } })
    if (!cfg) return res.status(503).json({ error: 'Keine aktive KI-Verbindung konfiguriert' })

    const branche = target.segment || 'B2B'
    const prompt = `Du bist ein erfahrener B2B-Vertriebsstratege im Bereich KI-Readiness-Beratung.

Aufgabe: Recherchiere "${target.companyName}" (Branche: ${branche}) gründlich im Web und erstelle ein vollständiges Recherche-Profil.

Führe mindestens 6 gezielte Suchanfragen mit dem search_news-Tool durch – variiere die Suchbegriffe für maximale Abdeckung:
1. Allgemeine Unternehmensnachrichten ("${target.companyName}")
2. Strategie, Transformation, KI oder Digitalisierung ("${target.companyName}" KI OR Digitalisierung OR Strategie)
3. Jahresbericht oder Finanzergebnisse ("${target.companyName}" Jahresbericht OR Ergebnis OR Umsatz)
4. Aktuelle Branchentrends (${branche} Trends OR Regulierung OR Herausforderungen 2025 OR 2026)
5. Wettbewerb und Marktumfeld (${branche} Wettbewerb OR Marktanteile OR neue Anbieter)
6. Weitere spezifische Themen, die sich aus den bisherigen Ergebnissen ergeben

Antworte nach den Suchen NUR mit einem JSON-Objekt ohne Markdown:
{"unternehmensprofil":"2-3 Sätze: was das Unternehmen macht und was es aktuell bewegt – belegt durch Suchergebnisse","ansatzpunkte":["konkreter KI-Ansatzpunkt mit Bezug zu einer aktuellen Entwicklung"],"hypothesen":["vermuteter Schmerz/Problem – als Hypothese kennzeichnen"],"rollen":["passende Entscheider-Rolle für KI-Readiness-Gespräch"],"pruefen":["was vor der Ansprache noch zu verifizieren ist (Quelle nennen)"],"naechsterSchritt":"ein konkreter, umsetzbarer nächster Recherche- oder Vertriebsschritt"}
Je Liste höchstens 5 Einträge. Stütze alles auf Suchergebnisse; kennzeichne unbelegte Annahmen als Hypothese.

CRM-STAMMDATEN:
${buildContext(target)}`

    let raw = ''
    let articleCount = 0
    try {
      const { finalText, collectedArticles } = await runResearchAgent(cfg, prompt)
      raw = finalText.trim()
      articleCount = collectedArticles.length
    } catch (err) {
      return fail(res, err)
    }

    const data = normalizeResearch(parseJsonObject(raw))
    const text = researchToText(data) || raw
    return res.json({ text, data, targetId: target.id, companyName: target.companyName, sources: articleCount })
  } catch (err) {
    return fail(res, err)
  }
})

// POST /api/acquisition-ai/email
// mode: 'intro' (Default) | 'linkedin' | 'termin' | 'followup' | 'angebot' | 'fragebogen'
router.post('/email', requireTarget, async (req, res) => {
  try {
    const target = await loadTarget(req.body.targetId)
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' })
    const sender = req.user?.name || 'Ihr innolab Team'
    const mode = typeof req.body.mode === 'string' ? req.body.mode : 'intro'
    // Vom Nutzer festgelegter Termin (Frontend) hat Vorrang vor dem gespeicherten Wert.
    const appointmentDate = String(req.body.appointmentDate || '').slice(0, 10)
    const hasAppt = /^\d{4}-\d{2}-\d{2}$/.test(appointmentDate)
    const apptText = hasAppt ? deDate(appointmentDate) : ''
    // Bis zu drei konkrete Terminvorschläge (Datum + Uhrzeit) aus dem Frontend.
    const rawSlots = Array.isArray(req.body.appointmentSlots) ? req.body.appointmentSlots : []
    const slots = rawSlots
      .filter((s) => typeof s === 'string' && s.trim())
      .slice(0, 3)
      .map(slotText)
    const hasSlots = slots.length > 0
    const useFixed = !hasSlots && hasAppt
    const MODES = {
      intro: `Du schreibst eine kalte B2B-E-Mail (Deutsch, Sie-Form, max. 160 Wörter) für einen KI-Readiness-Sprint. Ausgabeformat exakt:\nBetreff: <Betreff>\n\n<E-Mail-Text>\n\nAbsender: ${sender} (innolab)\nBeziehe dich auf Branche, Anlass und einen konkreten Nutzen.${hasSlots || useFixed ? '' : ' Nenne genau einen Terminvorschlag (in 5 Werktagen).'} Keine Floskeln, keine erfundenen Referenzen.`,
      linkedin: `Du schreibst eine LinkedIn-Vernetzungsanfrage (Deutsch, Sie-Form, max. 300 Zeichen) für einen KI-Readiness-Sprint. Ausgabeformat exakt:\n<Anfragetext, ohne Betreff>\n\nAbsender: ${sender} (innolab)\nNenne einen konkreten Bezug und einen Mehrwert, keine Floskeln, keine erfundenen Fakten.`,
      termin: `Du schreibst eine Terminanfrage per E-Mail (Deutsch, Sie-Form, max. 120 Wörter) für einen KI-Readiness-Sprint. Ausgabeformat exakt:\nBetreff: <Betreff>\n\n<E-Mail-Text>\n\nAbsender: ${sender} (innolab)\n${hasSlots ? 'Biete die drei unten genannten Terminvorschläge als Auswahl an. Schlage keinen weiteren oder anderen Termin vor.' : useFixed ? 'Der Termin steht bereits fest – beziehe dich genau auf den unten genannten Termin und bitte um Bestätigung. Schlage keinen abweichenden Termin vor.' : 'Schlage zwei konkrete Termine in den nächsten 7 Werktagen vor.'} Kurz und verbindlich, keine Floskeln.`,
      followup: `Du schreibst eine Nachfass-E-Mail (Deutsch, Sie-Form, max. 90 Wörter) zu einem KI-Readiness-Sprint. Ausgabeformat exakt:\nBetreff: <Betreff>\n\n<E-Mail-Text>\n\nAbsender: ${sender} (innolab)\nGreife den bisherigen Kontakt auf, sei nicht aufdringlich, biete einen klaren nächsten Schritt.`,
      angebot: `Du schreibst eine E-Mail, mit der ein Angebot für einen KI-Readiness-Sprint übermittelt wird (Deutsch, Sie-Form, max. 140 Wörter). Ausgabeformat exakt:\nBetreff: <Betreff>\n\n<E-Mail-Text>\n\nAbsender: ${sender} (innolab)\nFasse Nutzen und Umfang in 2–3 Sätzen zusammen, verweise auf das beigefügte Angebot und schlage einen Termin zum Nachfassen vor. Keine erfundenen Preise oder Zahlen.`,
      fragebogen: `Du schreibst eine E-Mail, mit der der KI-Readiness-Fragebogen an den Kunden übermittelt wird (Deutsch, Sie-Form, max. 120 Wörter). Ausgabeformat exakt:\nBetreff: <Betreff>\n\n<E-Mail-Text>\n\nAbsender: ${sender} (innolab)\nErkläre kurz den Zweck des Fragebogens (Erfassung des Status quo für die Analyse), bitte um Ausfüllung und nenne einen konkreten Rücklauf-Zeitraum (ca. 5 Werktage). Erfinde keine Links oder Dateinamen – der Fragebogen wird separat bereitgestellt. Kurz und freundlich, keine Floskeln.`,
    }
    const instructions = MODES[mode] || MODES.intro
    const apptNote = hasSlots
      ? `\nWICHTIG: Der Nutzer hat genau diese Terminvorschläge festgelegt: ${slots.join('; ')}. Nenne in der E-Mail ausschließlich diese Termine (als Auswahl) und schlage keine weiteren oder anderen Termine vor.`
      : useFixed
        ? `\nWICHTIG: Der Nutzer hat als Termin für das Qualifizierungsgespräch den ${apptText} festgelegt. Beziehe dich in der Formulierung auf genau diesen Termin; schlage keinen anderen vor.`
        : ''
    const prompt = `${instructions}${apptNote}\nPrüfe § 7 UWG: Der Text dient als Entwurf, der Versand erfolgt nur mit Einwilligung.\n\nDATEN:\n${buildContext(target)}`
    return await generate(res, target, prompt, 700)
  } catch (err) {
    return fail(res, err)
  }
})

// POST /api/acquisition-ai/summary
router.post('/summary', requireTarget, async (req, res) => {
  try {
    const target = await loadTarget(req.body.targetId)
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' })
    const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 3000) : ''
    const prompt = `Fasse den Akquise-Stand des folgenden Zielkunden in max. 180 Wörtern zusammen (Deutsch). Gliedere in: Kernaussagen, offene Punkte, Risiken, Empfehlung für den nächsten Schritt. Erfinde nichts.\n\nDATEN:\n${buildContext(target)}${note ? `\n\nZusätzliche Notiz zu diesem Schritt:\n${note}` : ''}`
    return await generate(res, target, prompt, 800)
  } catch (err) {
    return fail(res, err)
  }
})

// POST /api/acquisition-ai/nextsteps
router.post('/nextsteps', requireTarget, async (req, res) => {
  try {
    const target = await loadTarget(req.body.targetId)
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' })
    const prompt = `Schlage genau drei konkrete nächste Schritte für diesen Akquise-Zielkunden vor (Deutsch). Format: je eine Zeile\n1. <Schritt> — <Begründung>\n2. ...\n3. ...\nBeachte den aktuellen Schritt und die letzten Aktivitäten; kein Schritt darf die Pipeline-Reihenfolge überspringen.\n\nDATEN:\n${buildContext(target)}`
    return await generate(res, target, prompt, 500)
  } catch (err) {
    return fail(res, err)
  }
})

// POST /api/acquisition-ai/usecases
router.post('/usecases', requireTarget, async (req, res) => {
  try {
    const target = await loadTarget(req.body.targetId)
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' })
    const prompt = `Erstelle 4 bis 6 KI-Use-Cases für diesen Zielkunden (Deutsch). Format: je eine Zeile\n- <Titel> — <Beschreibung> — <erwarteter Nutzen>\nPasse die Vorschläge an Branche und Unternehmensgröße an. Keine erfundenen Zahlen, Nutzen qualitativ beschreiben.\n\nDATEN:\n${buildContext(target)}`
    return await generate(res, target, prompt, 700)
  } catch (err) {
    return fail(res, err)
  }
})

// POST /api/acquisition-ai/transcript — Transkript eines Qualifizierungsgesprächs zusammenfassen
router.post('/transcript', requireTarget, async (req, res) => {
  try {
    const target = await loadTarget(req.body.targetId)
    if (!target) return res.status(404).json({ error: 'Zielkunde nicht gefunden' })
    const transcript = typeof req.body.transcript === 'string'
      ? req.body.transcript.trim().slice(0, 15000)
      : ''
    if (!transcript) return res.status(400).json({ error: 'Kein Transkript übergeben' })
    const prompt = `Du erhältst ein Gesprächsprotokoll oder Transkript eines Qualifizierungsgesprächs mit einem potenziellen B2B-Kunden. Fasse es strukturiert auf Deutsch zusammen. Gliedere deine Antwort exakt in diese Abschnitte:

**Bedarf:** Was braucht das Unternehmen konkret?
**Budget:** Gibt es Hinweise auf das Budget oder die Investitionsbereitschaft?
**Zeitrahmen:** Wann soll eine Lösung stehen?
**Entscheider:** Wer trifft die Entscheidung?
**Schmerzpunkte:** Was sind die größten aktuellen Probleme?
**Nächste Schritte:** Was wurde konkret vereinbart?

Halte dich ausschließlich an den Inhalt des Transkripts. Erfinde nichts. Maximal 300 Wörter.

ZIELKUNDE:
${buildContext(target)}

TRANSKRIPT:
${transcript}`
    return await generate(res, target, prompt, 1200)
  } catch (err) {
    return fail(res, err)
  }
})

// GET /api/acquisition-ai/insights — deterministische Kennzahlen-Hinweise
router.get('/insights', async (req, res) => {
  try {
    const pipeline = aggregateFlagSets()
    const now = new Date()
    const in7 = new Date(now.getTime() + 7 * 86400000)
    const items = []

    const targets = await prisma.acquisitionTarget.findMany({
      select: { status: true, segment: true, nextStepDue: true, nextStep: true, companyName: true },
    })
    const openTargets = targets.filter((t) => !pipeline.wonStatuses.includes(t.status) && !pipeline.lostStatuses.includes(t.status))

    const overdue = openTargets.filter((t) => t.nextStepDue && new Date(t.nextStepDue) < now)
    if (overdue.length) items.push(`${overdue.length} überfällige Wiedervorlage(n) – z. B. ${overdue.slice(0, 3).map((t) => t.companyName).join(', ')}.`)

    const dueSoon = openTargets.filter((t) => t.nextStepDue && new Date(t.nextStepDue) >= now && new Date(t.nextStepDue) <= in7)
    if (dueSoon.length) items.push(`${dueSoon.length} Wiedervorlage(n) in den nächsten 7 Tagen.`)

    const won = targets.filter((t) => pipeline.wonStatuses.includes(t.status))
    const lost = targets.filter((t) => pipeline.lostStatuses.includes(t.status))
    const decided = won.length + lost.length
    if (decided > 0) items.push(`Conversion: ${Math.round((won.length / decided) * 100)} % (${won.length} gewonnen / ${decided} entschieden).`)

    const segWon = won.reduce((acc, t) => {
      const key = t.segment || 'ohne Branche'
      acc[key] = (acc[key] || 0) + 1
      return acc
    }, {})
    const topSeg = Object.entries(segWon).sort((a, b) => b[1] - a[1])[0]
    if (topSeg) items.push(`Stärkste Branche bei Gewinnen: ${topSeg[0]} (${topSeg[1]}).`)

    const stale = await prisma.acquisitionOffer.findMany({
      where: {
        status: 'sent',
        sentAt: { lt: new Date(now.getTime() - 14 * 86400000) },
      },
      select: { offerNumber: true, sentAt: true },
    })
    if (stale.length) items.push(`${stale.length} Angebot(e) seit über 14 Tagen ohne Rückmeldung – nachfassen.`)

    const blocklistCount = await prisma.acquisitionBlocklist.count()
    if (blocklistCount) items.push(`${blocklistCount} Eintrag/Einträge auf der Kontaktsperrliste (DSGVO).`)

    if (!items.length) items.push('Keine Auffälligkeiten – Pipeline, Wiedervorlagen und Angebote sind aktuell.')

    res.json({ items, generatedAt: now.toISOString() })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

module.exports = router
