// Geführter Akquise-Workflow auf Basis der FESTEN App-Pipeline.
//
// Die Schritte kommen aus der Akquise-Pipeline (usePipelineFor → pipeline.steps):
// 17 Schritte in 5 Phasen, jeder mit Leitfaden (guide), Exit-Kriterien
// (exitCriteria) und Pflichtfeldern (requiredFields). Die manuellen
// „Weiter, wenn"-Häkchen werden in AcquisitionTarget.workflowData abgelegt
// (checks je Status) – entkoppelt vom Pipeline-`status`, damit die
// Schritt-Übergangsregeln (409) nicht ausgelöst werden.

import { exitState } from './acquisitionGuide'

export function stepKey(step) {
  return step?.slug || step?.status || ''
}

// Leere Workflow-Struktur; Startschritt = erster Pipeline-Schritt.
export function defaultWorkflowData(steps = []) {
  return { stage: steps[0] ? stepKey(steps[0]) : '', checks: {}, values: {}, aiResearch: null }
}

// Robust gegen fehlende/ungültige JSON-Strukturen aus der DB.
export function normalizeWorkflowData(raw, steps = []) {
  const keys = new Set(steps.map(stepKey))
  const fallback = steps[0] ? stepKey(steps[0]) : ''
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { stage: fallback, checks: {}, values: {}, aiResearch: null }
  }
  const ai = raw.aiResearch && typeof raw.aiResearch === 'object' && typeof raw.aiResearch.text === 'string'
    ? {
        text: raw.aiResearch.text,
        data: raw.aiResearch.data && typeof raw.aiResearch.data === 'object' ? raw.aiResearch.data : null,
        at: raw.aiResearch.at || null,
      }
    : null
  return {
    stage: keys.has(raw.stage) ? raw.stage : fallback,
    checks: raw.checks && typeof raw.checks === 'object' && !Array.isArray(raw.checks) ? raw.checks : {},
    values: raw.values && typeof raw.values === 'object' && !Array.isArray(raw.values) ? raw.values : {},
    aiResearch: ai,
  }
}

// Schritt „Unternehmen recherchieren" – hier gibt es die KI-Recherche.
export function isResearchStep(step) {
  if (!step) return false
  return step.slug === 'recherchiert' || /recherchieren/i.test(step.title || '')
}

export function stepByKey(steps, key) {
  return steps.find((s) => stepKey(s) === key) || steps[0] || null
}

export function stepIndex(steps, key) {
  const idx = steps.findIndex((s) => stepKey(s) === key)
  return idx < 0 ? 0 : idx
}

// Nächster Schritt in Reihenfolge – Wildcard-Ausgänge (Verlust/kein Interesse) übersprungen.
export function nextStep(steps, key) {
  const idx = steps.findIndex((s) => stepKey(s) === key)
  if (idx < 0) return null
  return steps.slice(idx + 1).find((s) => !s.isWildcard) || null
}

// Pflichtfelder → Formularfelder. Alle zeigen auf echte Zielkunden-Spalten.
export function stepFields(step) {
  return (step?.requiredFields || []).map((f) => ({
    key: f.payload,
    label: f.label,
    type: f.type || 'text',
    options: f.options || [],
    required: !!f.required,
    target: f.payload,
  }))
}

// Der erste Schritt („Zielkunde anlegen") ist durch das bloße Vorhandensein
// des Zielkunden immer schon erledigt – die Prozessseite läuft nur auf einem
// existierenden Zielkunden.
export function isCreationStep(step) {
  if (!step) return false
  return step.slug === 'offen' || step.title === 'Zielkunde anlegen'
}

// Erledigt-Zähler eines Schritts (Auto- + manuelle Exit-Kriterien).
// Der Recherche-Schritt gilt als erledigt, sobald eine KI-Recherche vorliegt.
export function stepProgress(step, { target, activities, checks, aiResearch } = {}) {
  if (isCreationStep(step)) return { done: 1, total: 1, complete: true }
  if (isResearchStep(step)) {
    const done = !!(aiResearch && aiResearch.text)
    return { done: done ? 1 : 0, total: 1, complete: done }
  }
  const state = exitState(step, { target, activities, checks })
  return { done: state.met, total: state.total, complete: state.complete }
}

export function isStepComplete(step, ctx) {
  return stepProgress(step, ctx).complete
}

// Gesamtfortschritt über alle Schritte.
export function overallProgress(steps = [], ctx = {}) {
  let done = 0
  let total = 0
  for (const step of steps) {
    const p = stepProgress(step, ctx)
    done += p.done
    total += p.total
  }
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

// Platzhalter in Vorlagen ({unternehmen}, {ansprechpartner}, …) ersetzen.
export function fillTemplate(text, target) {
  const values = {
    unternehmen: target?.companyName || '',
    ansprechpartner: target?.contactName || '',
    segment: target?.segment || '',
    branche: target?.segment || '',
    ort: target?.location || '',
    datum: new Date().toLocaleDateString('de-DE'),
  }
  return String(text || '').replace(
    /\{(unternehmen|ansprechpartner|segment|branche|ort|datum)\}/gi,
    (_, key) => values[key.toLowerCase()] ?? ''
  )
}

// ISO-/Date-Wert → „YYYY-MM-DD" für <input type="date">.
export function toDateInput(value) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// ISO-/Date-Wert → „YYYY-MM-DDTHH:mm" für <input type="datetime-local">.
export function toDateTimeInput(value) {
  if (!value) return ''
  const str = String(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return `${str}T00:00`
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Priorität 1/2/3 oder P1/P2/P3 (oder A/B/C) → A/B/C-Badge.
export function priorityBadge(priority) {
  const raw = String(priority ?? '').trim().toUpperCase().replace(/^P/, '')
  const map = { '1': 'A', '2': 'B', '3': 'C', A: 'A', B: 'B', C: 'C' }
  return map[raw] || (priority ? String(priority) : '—')
}
