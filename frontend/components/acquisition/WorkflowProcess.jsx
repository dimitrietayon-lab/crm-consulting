'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Activity, ArrowRight, Check, ChevronLeft, Copy, Globe, Linkedin,
  Loader2, Mail, Phone, Save, ShieldAlert, Sparkles, StickyNote, Trophy, Users,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/utils'
import { exitState } from '@/lib/acquisitionGuide'
import { usePipelineFor } from '@/lib/usePipeline'
import {
  defaultWorkflowData, fillTemplate, isCreationStep, isResearchStep, nextStep,
  normalizeWorkflowData, priorityBadge, stepByKey, stepFields, stepKey, stepProgress,
  toDateInput, toDateTimeInput,
} from '@/lib/acquisitionWorkflow'
import { processProgress } from '@/lib/pipelineLogic'

const CLS_FIELD =
  'w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500'

const ACTIVITY_META = {
  Call: { label: 'Anruf', Icon: Phone, cls: 'bg-blue-50 text-blue-600' },
  Meeting: { label: 'Meeting', Icon: Users, cls: 'bg-amber-50 text-amber-600' },
  Email: { label: 'E-Mail', Icon: Mail, cls: 'bg-cyan-50 text-cyan-600' },
  LinkedIn: { label: 'LinkedIn', Icon: Linkedin, cls: 'bg-indigo-50 text-indigo-600' },
  Note: { label: 'Notiz', Icon: StickyNote, cls: 'bg-gray-100 text-gray-500' },
  Task: { label: 'Aufgabe', Icon: Activity, cls: 'bg-green-50 text-green-600' },
}
const activityMeta = (type) =>
  ACTIVITY_META[type] || { label: type || 'Aktivität', Icon: Activity, cls: 'bg-gray-100 text-gray-500' }

const PRIORITY_CLS = {
  A: 'bg-red-50 text-red-700 border-red-200',
  B: 'bg-amber-50 text-amber-700 border-amber-200',
  C: 'bg-gray-50 text-gray-600 border-gray-200',
}

const nowLocal = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const ACTIVITY_TYPES = [
  { key: 'Call', label: 'Anruf' },
  { key: 'Meeting', label: 'Meeting' },
  { key: 'Email', label: 'E-Mail' },
  { key: 'LinkedIn', label: 'LinkedIn' },
  { key: 'Note', label: 'Notiz' },
]
const CHANNEL_FOR_TYPE = { Call: 'Telefon', Email: 'E-Mail', LinkedIn: 'LinkedIn' }

// KI-Assistent-Aktionen je Schritt – angepasst an den aktiven Pipeline-Schritt.
// Jede Aktion ruft POST /acquisition-ai/<endpoint> (Body { targetId, mode? }).
const AI_ACTIONS_BY_STEP = {
  // Lead-Gewinnung: jede Stufe bekommt passende Funktionen.
  offen: [
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
    { endpoint: 'summary', label: 'Kurzprofil', Icon: StickyNote },
  ],
  recherchiert: [
    { endpoint: 'usecases', label: 'Use-Case-Ideen', Icon: Sparkles },
    { endpoint: 'nextsteps', label: 'Zugangs-Ideen', Icon: Sparkles },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
  ],
  vernetzt: [
    // Keine E-Mail-Vorlage: bei „vernetzt" liegt noch keine E-Mail-Einwilligung vor (§ 7 UWG / DSGVO Art. 6).
    { endpoint: 'email', mode: 'linkedin', label: 'LinkedIn-Anfrage', Icon: Linkedin },
    { endpoint: 'nextsteps', label: 'Zugangs-Ideen', Icon: Sparkles },
  ],
  kontaktiert: [
    // Keine E-Mail-Vorlagen: bei Erstkontakt liegt noch keine E-Mail-Einwilligung vor (§ 7 UWG / DSGVO Art. 6).
    // Erstkontakt erfolgt ausschließlich telefonisch.
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  // Qualifizierung-Phase
  qualifizierungsgespraech: [
    { endpoint: 'email', mode: 'termin', label: 'Terminanfrage', Icon: Mail },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  'qualifizierungsgespraech-durchgefuehrt': [
    // 'summary' entfernt: ohne Transkript hat die KI keine Gesprächsgrundlage.
    // Das Transkript-Upload-Panel (s. u.) liefert stattdessen eine fundierte Zusammenfassung.
    { endpoint: 'usecases', label: 'Use-Case-Ideen', Icon: Sparkles },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  'uebergabe-an-engagement-manager': [
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  // Erstgespräch-Phase
  'erstgespraech-terminiert': [
    { endpoint: 'email', mode: 'termin', label: 'Terminanfrage', Icon: Mail },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  'erstgespraech-durchgefuehrt': [
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'usecases', label: 'Use-Case-Ideen', Icon: Sparkles },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  'fragebogen-geschickt': [
    { endpoint: 'email', mode: 'fragebogen', label: 'Fragebogen-E-Mail', Icon: Mail },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  // Angebot-Phase
  'angebot-in-vorbereitung': [
    { endpoint: 'usecases', label: 'Use-Case-Ideen', Icon: Sparkles },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  'angebot-versendet': [
    { endpoint: 'email', mode: 'angebot', label: 'Angebots-E-Mail', Icon: Mail },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  nachverhandlung: [
    { endpoint: 'email', mode: 'followup', label: 'Nachfassen', Icon: Mail },
    { endpoint: 'email', mode: 'termin', label: 'Terminanfrage', Icon: Mail },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  // Abschluss-Phase
  gewonnen: [
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  folgeprojekt: [
    { endpoint: 'usecases', label: 'Use-Case-Ideen', Icon: Sparkles },
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
    { endpoint: 'nextsteps', label: 'Nächste Schritte', Icon: Sparkles },
  ],
  verlust: [
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
  ],
  'kein-interesse': [
    { endpoint: 'summary', label: 'Zusammenfassung', Icon: StickyNote },
  ],
}
const AI_ACTIONS_DEFAULT = [
  { endpoint: 'email', mode: 'intro', label: 'Intro-Nachricht', Icon: Mail },
  { endpoint: 'email', mode: 'linkedin', label: 'LinkedIn-Anfrage', Icon: Linkedin },
  { endpoint: 'nextsteps', label: 'Zugangs-Ideen', Icon: Sparkles },
]
function aiActionsForStep(step) {
  return (step && AI_ACTIONS_BY_STEP[step.slug]) || AI_ACTIONS_DEFAULT
}
function defaultActivityType(step) {
  const t = step?.activityType
  return ACTIVITY_TYPES.some((a) => a.key === t) ? t : 'Note'
}

// Vorlagen sind Kanal-Textbausteine – nur in Schritten mit Aussendung/Kontakt zeigen.
const TEMPLATE_STEPS = new Set(['vernetzt', 'kontaktiert', 'fragebogen-geschickt', 'angebot-versendet', 'nachverhandlung'])
function showTemplatesForStep(step) {
  if (!step) return false
  return TEMPLATE_STEPS.has(step.slug) || ['Email', 'LinkedIn', 'Call'].includes(step.activityType)
}

// Schritte, in denen eine E-Mail direkt (via Outlook/mailto) versendet werden kann.
// 'kontaktiert' bewusst ausgeschlossen: beim Erstkontakt liegt noch keine E-Mail-Einwilligung vor (§ 7 UWG).
const EMAIL_STEPS = new Set(['qualifizierungsgespraech', 'erstgespraech-terminiert', 'fragebogen-geschickt', 'angebot-versendet', 'nachverhandlung'])

// Schritte mit drei Terminvorschlägen (Datum + Uhrzeit) für die KI-Terminanfrage.
const PROPOSAL_STEPS = new Set(['qualifizierungsgespraech', 'erstgespraech-terminiert', 'nachverhandlung'])

// Termin-Felder (firstMeetingDate) bekommen Datum UND Uhrzeit.
function isDateTimeField(field) {
  return field?.type === 'datetime-local' || field?.target === 'firstMeetingDate'
}

// ── Leichte Formatierung der KI-Antworten ──────────────────────────────────
// Die KI liefert Markdown-freundlichen Text (**fett**, - / 1. Listen, # Titel).
// Dieser Renderer stellt ihn lesbar dar, ohne eine zusätzliche Bibliothek.
const HEADING_CLS = {
  1: 'text-sm font-bold text-gray-900',
  2: 'text-[13px] font-semibold text-gray-900',
  3: 'text-xs font-semibold text-gray-800',
}

function renderInline(text, keyBase = 'x') {
  const nodes = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let last = 0
  let m
  let i = 0
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index))
    const tok = m[0]
    if (tok.startsWith('**')) {
      nodes.push(
        <strong key={`${keyBase}-b${i}`} className="font-semibold text-gray-900">{tok.slice(2, -2)}</strong>
      )
    } else {
      nodes.push(
        <code key={`${keyBase}-c${i}`} className="rounded bg-gray-100 px-1 py-0.5 text-[11px] text-gray-800">{tok.slice(1, -1)}</code>
      )
    }
    last = m.index + tok.length
    i += 1
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function FormattedText({ text, className = '' }) {
  const lines = String(text || '').split(/\r?\n/)
  const blocks = []
  let list = null
  let listId = 0

  const flush = () => {
    if (!list) return
    const ListTag = list.type === 'ol' ? 'ol' : 'ul'
    const cls = list.type === 'ol' ? 'list-decimal pl-4 space-y-0.5' : 'list-disc pl-4 space-y-0.5'
    const id = listId++
    blocks.push(
      <ListTag key={`l-${id}`} className={cls}>
        {list.items.map((it, idx) => (
          <li key={idx}>{renderInline(it, `l${id}-${idx}`)}</li>
        ))}
      </ListTag>
    )
    list = null
  }

  lines.forEach((raw, idx) => {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim()) { flush(); return }
    const h = line.match(/^(#{1,3})\s+(.+)$/)
    const bullet = line.match(/^\s*[-•*]\s+(.+)$/)
    const num = line.match(/^\s*\d+[.)]\s+(.+)$/)
    if (h) {
      flush()
      const lvl = Math.min(h[1].length, 3)
      blocks.push(<p key={`h-${idx}`} className={`${HEADING_CLS[lvl]} ${lvl > 1 ? 'mt-1' : ''}`}>{renderInline(h[2], `h${idx}`)}</p>)
    } else if (bullet) {
      if (!list || list.type !== 'ul') { flush(); list = { type: 'ul', items: [] } }
      list.items.push(bullet[1])
    } else if (num) {
      if (!list || list.type !== 'ol') { flush(); list = { type: 'ol', items: [] } }
      list.items.push(num[1])
    } else {
      flush()
      blocks.push(<p key={`p-${idx}`} className="leading-relaxed">{renderInline(line, `p${idx}`)}</p>)
    }
  })
  flush()

  if (!blocks.length) return null
  return <div className={`space-y-1.5 ${className}`}>{blocks}</div>
}

export default function WorkflowProcess({ targetId }) {
  const router = useRouter()

  const [target, setTarget] = useState(null)
  const [activities, setActivities] = useState([])
  const [templates, setTemplates] = useState([])
  const [services, setServices] = useState([])
  const [loading, setLoading] = useState(true)

  const [workflow, setWorkflow] = useState(defaultWorkflowData())
  const [targetEdits, setTargetEdits] = useState({}) // Felder, die auf echte Zielkunden-Spalten zeigen
  const [activeStepSlug, setActiveStepSlug] = useState('')
  const [activeView, setActiveView] = useState('stage') // 'stage' | 'overview'

  const [nextStepText, setNextStepText] = useState('')
  const [nextStepDue, setNextStepDue] = useState('')
  const [saving, setSaving] = useState(false)

  const [aiLoading, setAiLoading] = useState(false)
  const [aiText, setAiText] = useState('')
  const [aiError, setAiError] = useState('')

  const [researchLoading, setResearchLoading] = useState(false)
  const [researchError, setResearchError] = useState('')

  const [transcript, setTranscript] = useState('')
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [transcriptError, setTranscriptError] = useState('')

  const [actForm, setActForm] = useState({ type: 'Note', date: '', summary: '', nextSteps: '' })
  const [loggingActivity, setLoggingActivity] = useState(false)

  // Feste App-Pipeline (17 Schritte, 5 Phasen)
  const pipeline = usePipelineFor(target)
  const steps = pipeline?.steps || []
  const stages = pipeline?.stages || []

  const fetchAll = useCallback(async () => {
    setLoading(true)
    try {
      const [t, acts, tpl] = await Promise.all([
        api.get(`/acquisition/${targetId}`),
        api.get(`/acquisition/${targetId}/activities`).catch(() => []),
        api.get('/acquisition-outreach/templates?active=true').catch(() => []),
      ])
      const wf = normalizeWorkflowData(t?.workflowData, steps)
      // Aktueller Schritt = Pipeline-Status (Single Source of Truth, wie Detailseite).
      // Steht der Status noch auf dem Anlage-Schritt, starten wir am ersten echten Schritt.
      const st = steps.find((s) => s.status === t?.status)
      const anchor = (st && !isCreationStep(st)) ? st : steps.find((s) => !isCreationStep(s))
      const startKey = anchor ? stepKey(anchor) : wf.stage
      setTarget(t)
      setActivities(Array.isArray(acts) ? acts : [])
      setTemplates(Array.isArray(tpl) ? tpl : [])
      setWorkflow({ ...wf, stage: startKey })
      setActiveStepSlug(startKey)
      setTargetEdits({})
      setNextStepText(t?.nextStep || '')
      setNextStepDue(toDateInput(t?.nextStepDue))
    } catch {
      toast.error('Fehler beim Laden des Zielkunden')
    } finally {
      setLoading(false)
    }
    // steps kommt aus der Pipeline; einmalig beim Laden normalisieren.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId])

  useEffect(() => { fetchAll() }, [fetchAll])

  useEffect(() => {
    api.get('/proposals/services')
      .then((data) => setServices(Array.isArray(data) ? data : data.services || []))
      .catch(() => {})
  }, [])

  useEffect(() => { setActForm((f) => ({ ...f, date: nowLocal() })) }, [])

  const blocked = target?.blocklisted === true
  const callAttempts = target?.callAttempts || 0
  const ctx = useMemo(
    () => ({ target, activities, checks: workflow.checks, aiResearch: workflow.aiResearch }),
    [target, activities, workflow.checks, workflow.aiResearch]
  )

  const activeStep = stepByKey(steps, activeStepSlug)
  // „Zielkunde anlegen" ist der Einstiegsschritt – der Zielkunde existiert auf
  // dieser Seite bereits, daher wird er nicht mehr als Schritt angezeigt.
  const visibleSteps = useMemo(() => steps.filter((s) => !isCreationStep(s)), [steps])
  const statusStep = steps.find((s) => s.status === target?.status) || null
  const firstRealStep = visibleSteps[0] || null
  // Aktueller Schritt = Pipeline-Status (Anlage-Schritt wird auf den ersten echten Schritt abgebildet).
  const currentStep = (statusStep && !isCreationStep(statusStep))
    ? statusStep
    : (firstRealStep || statusStep || stepByKey(steps, workflow.stage))
  const currentOrder = currentStep ? (currentStep.order || 0) : 0
  // „Erledigt" = Schritt liegt vor dem aktuellen Status (gleiche Logik wie StageStrip).
  const isDone = (step) => !!currentStep && !isCreationStep(step) && (step?.order || 0) < currentOrder
  // Vorrücken: Status einen legalen Schritt weiterziehen. Solange der Status noch
  // der Anlage-Schritt ist, startet der erste Klick den Prozess am ersten echten Schritt.
  const onCurrentStep = !!activeStep && !!currentStep && stepKey(activeStep) === stepKey(currentStep)
  const isAtCreation = !!statusStep && isCreationStep(statusStep)
  const nextAdvance = !isAtCreation && currentStep ? nextStep(steps, stepKey(currentStep)) : null
  const advanceStatus = (isAtCreation ? currentStep?.status : nextAdvance?.status) || null
  const advanceTarget = (isAtCreation ? currentStep : nextAdvance) || null
  const activeStepNo = activeStep ? visibleSteps.findIndex((s) => stepKey(s) === stepKey(activeStep)) + 1 : 0
  const activeStageLabel = activeStep ? (stages.find((s) => s.key === activeStep.stageKey)?.label || '') : ''
  const overall = useMemo(() => {
    const done = visibleSteps.filter((s) => (s.order || 0) < currentOrder).length
    const total = visibleSteps.length
    const percent = processProgress(target?.status, pipeline)?.percent || 0
    return { done, total, percent }
  }, [visibleSteps, currentOrder, target?.status, pipeline])
  const aiActions = useMemo(() => aiActionsForStep(activeStep), [activeStep])

  // Aktivitäts-Vorbelegung passt zum aktiven Schritt (z. B. Anruf bei „Erstkontakt").
  useEffect(() => {
    setActForm((f) => ({ ...f, type: blocked ? 'Note' : defaultActivityType(activeStep) }))
  }, [activeStep?.slug, activeStep?.activityType, blocked])

  // Schrittwechsel: alte KI-Antwort nicht in den neuen Schritt "durchschleppen".
  useEffect(() => {
    setAiText('')
    setAiError('')
  }, [activeStep?.slug])

  // ── Feldwerte (alle Felder zeigen auf echte Zielkunden-Spalten) ──────────
  function fieldValue(field) {
    if (targetEdits[field.target] !== undefined) return targetEdits[field.target]
    const v = target?.[field.target]
    if (isDateTimeField(field)) return toDateTimeInput(v)
    if (field.type === 'date') return toDateInput(v)
    if (v === null || v === undefined) return ''
    return String(v)
  }

  function setFieldValue(field, value) {
    setTargetEdits((prev) => ({ ...prev, [field.target]: value }))
  }

  function mappedPayload() {
    const payload = {}
    for (const [key, value] of Object.entries(targetEdits)) {
      payload[key] = value === '' ? null : value
    }
    return payload
  }

  async function toggleCheck(step, taskKey) {
    if (!step?.status) return
    const prev = workflow
    const statusChecks = { ...(prev.checks?.[step.status] || {}) }
    if (statusChecks[taskKey]) delete statusChecks[taskKey]
    else statusChecks[taskKey] = true
    const checks = { ...prev.checks }
    if (Object.keys(statusChecks).length) checks[step.status] = statusChecks
    else delete checks[step.status]
    const nextWf = { ...prev, checks }
    setWorkflow(nextWf)
    try {
      await api.put(`/acquisition/${targetId}`, { workflowData: nextWf })
    } catch {
      toast.error('Konnte Prüfstatus nicht speichern')
      setWorkflow(prev)
    }
  }

  async function persist(wfOverride, extra = {}) {
    const wf = wfOverride || workflow
    setSaving(true)
    try {
      const updated = await api.put(`/acquisition/${targetId}`, {
        workflowData: wf,
        ...mappedPayload(),
        ...extra,
      })
      setTarget((prev) => ({ ...(prev || {}), ...updated }))
      setTargetEdits({})
      return true
    } catch (err) {
      toast.error(err.message || 'Speichern fehlgeschlagen')
      return false
    } finally {
      setSaving(false)
    }
  }

  function validateRequired(step) {
    for (const f of stepFields(step)) {
      if (f.required && (fieldValue(f) === '' || fieldValue(f) === null)) {
        toast.error(`Bitte „${f.label}“ ausfüllen`)
        return false
      }
    }
    return true
  }

  async function handleSave() {
    if (activeStep && !validateRequired(activeStep)) return
    const ok = await persist()
    if (ok) toast.success('Gespeichert')
  }

  async function handleSaveAndNext() {
    if (activeStep && !validateRequired(activeStep)) return
    if (!advanceTarget || !advanceStatus) {
      const ok = await persist()
      if (ok) toast.success('Gespeichert')
      return
    }
    const nextWf = { ...workflow, stage: stepKey(advanceTarget) }
    const ok = await persist(nextWf, { status: advanceStatus })
    if (ok) {
      setWorkflow(nextWf)
      setActiveStepSlug(stepKey(advanceTarget))
      setActiveView('stage')
      toast.success(isAtCreation ? 'Prozess gestartet' : `Weiter: ${advanceTarget.title || advanceTarget.label}`)
    }
  }

  async function handlePark() {
    const ok = await persist()
    if (ok) {
      toast.success('Gespeichert')
      router.push(`/akquise/${targetId}`)
    }
  }

  // Phasen-Tab öffnen: behält den Schritt, wenn er zur Phase gehört,
  // sonst ersten offenen (oder ersten) Schritt der Phase wählen.
  function openPhase(stage) {
    const list = (pipeline?.stepsByStage?.get(stage.key) || []).filter((s) => !isCreationStep(s))
    if (!list.length) return
    const keep = list.find((s) => stepKey(s) === activeStepSlug)
    const target = keep || list.find((s) => !isDone(s)) || list[0]
    setActiveStepSlug(stepKey(target))
    setActiveView('stage')
  }

  async function runAi(endpoint, mode) {
    setAiLoading(true)
    setAiError('')
    setAiText('')
    try {
      const body = { targetId }
      if (mode) body.mode = mode
      // Vom Nutzer festgelegten Termin (ggf. noch ungespeichert) an die KI übergeben.
      const appt = toDateInput(
        targetEdits.firstMeetingDate !== undefined ? targetEdits.firstMeetingDate : target?.firstMeetingDate
      )
      if (appt) body.appointmentDate = appt
      // Drei Terminvorschläge der aktuellen Stufe (Qualifizierungsgespräch planen).
      const slotStatus = activeStep?.status
      const slots = ['slot1', 'slot2', 'slot3']
        .map((k) => workflow.values?.[slotStatus]?.[k])
        .filter((v) => typeof v === 'string' && v.trim())
      if (slots.length) body.appointmentSlots = slots
      const data = await api.post(`/acquisition-ai/${endpoint}`, body)
      setAiText(data?.text || '')
    } catch (err) {
      setAiError(err?.message || 'KI nicht verfügbar')
    } finally {
      setAiLoading(false)
    }
  }

  // Transkript-Zusammenfassung für „Qualifizierungsgespräch durchgeführt".
  async function runTranscript() {
    if (!transcript.trim()) return
    setTranscriptLoading(true)
    setTranscriptError('')
    setAiText('')
    setAiError('')
    try {
      const res = await api.post('/acquisition-ai/transcript', { targetId, transcript })
      setAiText(res?.text || '')
      toast.success('Zusammenfassung erstellt')
    } catch (err) {
      const msg = err?.message || 'KI nicht verfügbar'
      setTranscriptError(msg)
      toast.error(msg)
    } finally {
      setTranscriptLoading(false)
    }
  }

  function handleTranscriptFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => setTranscript(ev.target?.result || '')
    reader.readAsText(file, 'UTF-8')
    e.target.value = ''
  }

  // KI-Recherche für den Schritt „Unternehmen recherchieren".
  // Ergebnis wird in workflowData.aiResearch gespeichert und bleibt erhalten.
  async function runResearch() {
    setResearchLoading(true)
    setResearchError('')
    try {
      const res = await api.post('/acquisition-ai/research', { targetId })
      const text = String(res?.text || '').trim()
      if (!text) throw new Error('Die KI hat keine Antwort geliefert')
      const aiResearch = { text, data: res?.data || null, at: new Date().toISOString() }
      const nextWf = { ...workflow, aiResearch }
      setWorkflow(nextWf)
      await api.put(`/acquisition/${targetId}`, { workflowData: nextWf })
      toast.success('KI-Recherche erstellt')
    } catch (err) {
      const msg = err?.message || 'KI nicht verfügbar'
      setResearchError(msg)
      toast.error(msg)
    } finally {
      setResearchLoading(false)
    }
  }

  // „Ergebnisse dieser Stufe" (Stufe „Unternehmen recherchieren") liegen in
  // workflowData.values[status] – sichtbar editierbar und per Speichern persistent.
  function stepValue(key) {
    return workflow.values?.[activeStep?.status]?.[key] ?? ''
  }
  function setStepValue(key, value) {
    if (!activeStep) return
    const status = activeStep.status
    setWorkflow((prev) => {
      const cur = (prev.values && prev.values[status]) || {}
      return { ...prev, values: { ...(prev.values || {}), [status]: { ...cur, [key]: value } } }
    })
  }

  // KI-Recherche → „Ergebnisse dieser Stufe" (kontakt / hypothese / verifiziert).
  async function applyResearchToFields() {
    const d = workflow.aiResearch?.data
    if (!d || !activeStep) return
    const status = activeStep.status
    const kontakt = (d.rollen || []).slice(0, 2).join(' / ')
    const hypothese = (d.hypothesen || []).map((x) => `- ${x}`).join('\n')
    const verifiziert = (d.pruefen || []).map((x) => `- [ ] ${x}`).join('\n')
    const nextWf = {
      ...workflow,
      values: { ...(workflow.values || {}), [status]: { ...(workflow.values?.[status] || {}), kontakt, hypothese, verifiziert } },
    }
    setWorkflow(nextWf)
    try {
      await api.put(`/acquisition/${targetId}`, { workflowData: nextWf })
      toast.success('Felder vorausgefüllt – bitte prüfen und speichern')
    } catch (err) {
      toast.error(err?.message || 'Übernehmen fehlgeschlagen')
    }
  }

  // KI-Recherche → Nächster Schritt des Zielkunden.
  async function applyResearchNextStep() {
    const ns = workflow.aiResearch?.data?.naechsterSchritt
    if (!ns) return
    try {
      const updated = await api.put(`/acquisition/${targetId}`, { nextStep: ns })
      setTarget((prev) => ({ ...(prev || {}), ...updated }))
      setNextStepText(ns)
      toast.success('Nächster Schritt übernommen')
    } catch (err) {
      toast.error(err?.message || 'Übernehmen fehlgeschlagen')
    }
  }

  // KI-Recherche → allgemeine Notizen des Zielkunden anhängen.
  async function applyResearchToNotes() {
    const text = workflow.aiResearch?.text
    if (!text) return
    const cur = String(target?.notes || '').trim()
    const notes = cur ? `${cur}\n\n${text}` : text
    try {
      const updated = await api.put(`/acquisition/${targetId}`, { notes })
      setTarget((prev) => ({ ...(prev || {}), ...updated }))
      toast.success('In Notizen übernommen')
    } catch (err) {
      toast.error(err?.message || 'Übernehmen fehlgeschlagen')
    }
  }

  async function copy(text) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Kopiert')
    } catch {
      toast.error('Kopieren nicht möglich')
    }
  }

  // „In Outlook öffnen": öffnet den Standard-Mail-Client (Outlook) mit dem
  // aktuellen KI-Entwurf als mailto:-Draft (Empfänger, Betreff, Text).
  function openOutlookEmail() {
    if (blocked) return
    const recipient = String(target?.contactEmail || '').trim()
    if (!recipient) {
      toast.error('Keine E-Mail-Adresse beim Zielkunden hinterlegt')
      return
    }
    let subject = ''
    let body = aiText || ''
    const m = body.match(/^\s*Betreff:\s*(.+)$/im)
    if (m) {
      subject = m[1].trim()
      body = body.replace(/^\s*Betreff:\s*.+\r?\n?/im, '')
    }
    body = body.replace(/^\s*Absender:.*$/im, '').trim()
    if (!subject) subject = `KI-Readiness Sprint – ${target?.companyName || ''}`.trim()
    const params = []
    if (subject) params.push(`subject=${encodeURIComponent(subject)}`)
    if (body) params.push(`body=${encodeURIComponent(body)}`)
    const url = `mailto:${recipient}${params.length ? `?${params.join('&')}` : ''}`
    window.location.href = url
  }

  async function submitActivity(e) {
    e.preventDefault()
    const type = blocked ? 'Note' : actForm.type
    if (type === 'Call' && callAttempts >= 3) {
      toast.error('Maximal drei Anrufversuche pro Zielkunde erreicht')
      return
    }
    setLoggingActivity(true)
    try {
      const activity = await api.post(`/acquisition/${targetId}/activities`, {
        type,
        summary: actForm.summary || null,
        nextSteps: actForm.nextSteps || null,
        channel: CHANNEL_FOR_TYPE[type] || null,
        date: actForm.date ? new Date(actForm.date).toISOString() : new Date().toISOString(),
      })
      setActivities((prev) => [activity, ...prev])
      if (typeof activity?.callAttempts === 'number') {
        setTarget((prev) => (prev ? { ...prev, callAttempts: activity.callAttempts } : prev))
      }
      setActForm({ type: blocked ? 'Note' : defaultActivityType(activeStep), date: nowLocal(), summary: '', nextSteps: '' })
      toast.success('Aktivität gespeichert')
    } catch (err) {
      toast.error(err.message || 'Fehler beim Speichern')
    } finally {
      setLoggingActivity(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    )
  }

  if (!target) {
    return <div className="text-gray-500 p-8">Zielkunde nicht gefunden.</div>
  }

  if (!steps.length || !activeStep) {
    return <div className="text-gray-500 p-8">Keine Akquise-Pipeline verfügbar.</div>
  }

  const prio = priorityBadge(target.priority)
  const activeExit = exitState(activeStep, ctx)
  const activeDone = isCreationStep(activeStep)
  const guide = Array.isArray(activeStep.guide) ? activeStep.guide : []
  const fields = stepFields(activeStep)

  return (
    <div className="space-y-4">
      {/* ── Kopf ─────────────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <button
              onClick={() => router.push(`/akquise/${targetId}`)}
              className="mt-1 flex items-center gap-1 text-gray-500 hover:text-gray-800 text-sm transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4" /> Zurück
            </button>
            <div className="h-8 w-px bg-gray-200 mt-0.5" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold border ${PRIORITY_CLS[prio] || PRIORITY_CLS.C}`}>
                  Prio {prio}
                </span>
                <h1 className="text-xl font-bold text-gray-900 truncate">{target.companyName}</h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                  {currentStep?.title || currentStep?.label || '—'}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-gray-500">
                {target.segment && <span>{target.segment}</span>}
                {target.bundesland && <><span className="text-gray-300">·</span><span>{target.bundesland}</span></>}
                {target.contactSource && <><span className="text-gray-300">·</span><span>Quelle: {target.contactSource}</span></>}
                {target.website && (
                  <>
                    <span className="text-gray-300">·</span>
                    <a
                      href={/^https?:\/\//i.test(target.website) ? target.website : `https://${target.website}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                    >
                      <Globe className="w-3 h-3" /> {target.website.replace(/^https?:\/\//i, '')}
                    </a>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Phasen-Tabs ───────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-200 bg-white p-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {stages.map((stage) => {
            const stageSteps = (pipeline.stepsByStage?.get(stage.key) || []).filter((s) => !isCreationStep(s))
            if (!stageSteps.length) return null
            const done = stageSteps.filter((s) => isDone(s)).length
            const total = stageSteps.length
            const isActive = activeView === 'stage' && activeStep?.stageKey === stage.key
            return (
              <button
                key={stage.key}
                onClick={() => openPhase(stage)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  isActive ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <span>{stage.label}</span>
                <span className={`tabular-nums ${isActive ? 'text-blue-100' : 'text-gray-400'}`}>{done}/{total}</span>
              </button>
            )
          })}
          <button
            onClick={() => setActiveView('overview')}
            className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              activeView === 'overview' ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" /> Überblick
          </button>
        </div>
      </div>

      {/* ── Schritt-Sub-Tabs der aktiven Phase ────────────────────────────── */}
      {activeView === 'stage' && (
        <div className="flex flex-wrap gap-2">
          {(pipeline.stepsByStage?.get(activeStep?.stageKey) || []).filter((s) => !isCreationStep(s)).map((step) => {
            const p = stepProgress(step, ctx)
            const complete = isDone(step)
            const isActive = stepKey(step) === activeStepSlug
            return (
              <button
                key={step.slug || step.status}
                onClick={() => setActiveStepSlug(stepKey(step))}
                title={step.title || step.label}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                  isActive
                    ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-200'
                    : complete
                      ? 'border-green-200 bg-green-50 hover:bg-green-100'
                      : 'border-gray-200 bg-white hover:border-blue-300'
                }`}
              >
                <span className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold shrink-0 ${
                  complete ? 'bg-green-600 text-white' : isActive ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'
                }`}>
                  {complete ? <Check className="w-3.5 h-3.5" /> : step.order}
                </span>
                <span className="min-w-0">
                  <span className={`block text-xs font-semibold truncate max-w-[10rem] ${isActive ? 'text-blue-800' : 'text-gray-800'}`}>
                    {step.label || step.title}
                  </span>
                  <span className="block text-[11px] text-gray-500 tabular-nums">{p.done}/{p.total}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {blocked && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-red-100 text-red-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-red-700">Kontaktsperre · DSGVO Art. 21</p>
            <p className="text-sm text-red-900">
              Dieser Zielkunde hat der Kontaktaufnahme widersprochen. Anrufe, E-Mails, LinkedIn und Termine sind gesperrt –
              es können nur interne Notizen erfasst werden.
            </p>
          </div>
        </div>
      )}

      {activeView === 'overview' ? (
        <OverviewPanel
          target={target}
          activities={activities}
          overall={overall}
          steps={visibleSteps}
          stages={stages}
          stepsByStage={pipeline.stepsByStage}
          ctx={ctx}
          currentStep={currentStep}
          nextStepText={nextStepText}
          nextStepDue={nextStepDue}
          onOpenStep={(slug) => { setActiveStepSlug(slug); setActiveView('stage') }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* ── Hauptpanel ─────────────────────────────────────────────── */}
          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-600">
                Schritt {activeStepNo || 1} von {visibleSteps.length}{activeStageLabel ? ` · ${activeStageLabel}` : ''}
              </p>
              <h2 className="mt-1 text-lg font-bold text-gray-900">{activeStep.title || activeStep.label}</h2>
              {activeStep.description && <p className="mt-1 text-sm text-gray-600 leading-relaxed">{activeStep.description}</p>}

              {isResearchStep(activeStep) && (
                <div className="mt-4 rounded-lg border border-indigo-100 bg-gradient-to-b from-indigo-50/60 to-white p-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-gray-900">KI-Recherche</h3>
                      <p className="text-[11px] text-gray-500">Vorschlag aus der Akte, ungeprüft. Vor der Ansprache mit Quelle prüfen.</p>
                    </div>
                    <button
                      type="button"
                      onClick={runResearch}
                      disabled={researchLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 shrink-0"
                    >
                      {researchLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {workflow.aiResearch?.text ? 'Neu erstellen' : 'KI-Recherche starten'}
                    </button>
                  </div>
                  {researchLoading && (
                    <p className="mt-2 flex items-center gap-2 text-xs text-gray-500">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Die KI recherchiert … das dauert meist 20–60 Sekunden.
                    </p>
                  )}
                  {researchError && !researchLoading && (
                    <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">{researchError}</div>
                  )}
                  {workflow.aiResearch?.text && !researchLoading && (
                    <div className="mt-2">
                      <div className="max-h-80 overflow-y-auto rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-800">
                        <FormattedText text={workflow.aiResearch.text} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-gray-400 grow">
                          Erstellt {workflow.aiResearch.at ? formatDate(workflow.aiResearch.at) : '—'} · ungeprüft
                        </span>
                        <button
                          type="button"
                          onClick={() => copy(workflow.aiResearch.text)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
                        >
                          <Copy className="w-3 h-3" /> Kopieren
                        </button>
                        <button
                          type="button"
                          onClick={applyResearchToFields}
                          disabled={!(workflow.aiResearch.data && (workflow.aiResearch.data.rollen?.length || workflow.aiResearch.data.hypothesen?.length || workflow.aiResearch.data.pruefen?.length))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50"
                        >
                          In Felder übernehmen
                        </button>
                        <button
                          type="button"
                          onClick={applyResearchNextStep}
                          disabled={!workflow.aiResearch.data?.naechsterSchritt}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50"
                        >
                          Schritt übernehmen
                        </button>
                        <button
                          type="button"
                          onClick={applyResearchToNotes}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100"
                        >
                          In Notizen übernehmen
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeStep?.slug === 'qualifizierungsgespraech-durchgefuehrt' && (
                <div className="mt-4 rounded-lg border border-blue-100 bg-gradient-to-b from-blue-50/60 to-white p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shrink-0">
                      <StickyNote className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-gray-900">Gesprächsprotokoll / Transkript</h3>
                      <p className="text-[11px] text-gray-500">Transkript einfügen oder .txt-Datei hochladen – die KI erstellt daraus eine strukturierte Zusammenfassung.</p>
                    </div>
                  </div>
                  <textarea
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    rows={5}
                    placeholder="Transkript oder Gesprächsnotizen hier einfügen…"
                    className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
                      <input type="file" accept=".txt" className="sr-only" onChange={handleTranscriptFile} />
                      .txt hochladen
                    </label>
                    <button
                      type="button"
                      onClick={runTranscript}
                      disabled={transcriptLoading || !transcript.trim()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                    >
                      {transcriptLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      KI zusammenfassen
                    </button>
                    {transcript && (
                      <button
                        type="button"
                        onClick={() => { setTranscript(''); setTranscriptError('') }}
                        className="text-xs text-gray-400 hover:text-gray-600"
                      >
                        Leeren
                      </button>
                    )}
                  </div>
                  {transcriptError && !transcriptLoading && (
                    <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">{transcriptError}</div>
                  )}
                </div>
              )}

              {isResearchStep(activeStep) && (
                <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50/70 p-3">
                  <p className="text-xs font-semibold text-gray-800 mb-2">Ergebnisse dieser Stufe</p>
                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Ansprechrolle / Person</label>
                      <input
                        type="text"
                        value={stepValue('kontakt')}
                        onChange={(e) => setStepValue('kontakt', e.target.value)}
                        className={CLS_FIELD}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Schmerz-Hypothese</label>
                      <textarea
                        rows={2}
                        value={stepValue('hypothese')}
                        onChange={(e) => setStepValue('hypothese', e.target.value)}
                        className={`${CLS_FIELD} resize-none`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Was ist geprüft? (mit Quelle)</label>
                      <textarea
                        rows={2}
                        value={stepValue('verifiziert')}
                        onChange={(e) => setStepValue('verifiziert', e.target.value)}
                        className={`${CLS_FIELD} resize-none`}
                      />
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-gray-400">Wird mit „Speichern" gesichert.</p>
                </div>
              )}

              {activeStep && PROPOSAL_STEPS.has(activeStep.slug) && (
                <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50/70 p-3">
                  <p className="text-xs font-semibold text-gray-800 mb-1">Terminvorschläge</p>
                  <p className="text-[11px] text-gray-500 mb-2">Drei Termine (Datum & Uhrzeit) – die KI nutzt sie für die Terminanfrage.</p>
                  <div className="space-y-2">
                    {[1, 2, 3].map((n) => (
                      <div key={n}>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">Vorschlag {n}</label>
                        <input
                          type="datetime-local"
                          value={stepValue(`slot${n}`) || ''}
                          onChange={(e) => setStepValue(`slot${n}`, e.target.value)}
                          className={CLS_FIELD}
                        />
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] text-gray-400">Wird mit „Speichern" gesichert und bei der KI-Formulierung berücksichtigt.</p>
                </div>
              )}

              {guide.length > 0 && (
                <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50/70 p-3">
                  <p className="text-xs font-semibold text-gray-800 mb-1.5">Leitfaden</p>
                  <ol className="space-y-1">
                    {guide.map((text, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                        <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                        <span className="leading-relaxed">{text}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Weiter, wenn */}
              <div className="mt-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-semibold text-gray-800">Weiter, wenn:</span>
                  <span className="text-[11px] text-gray-400 tabular-nums">{activeDone ? 'erledigt' : `${activeExit.met}/${activeExit.total} erfüllt`}</span>
                </div>
                {activeDone ? (
                  <p className="flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-2.5 py-2 text-xs font-medium text-green-700">
                    <Check className="w-3.5 h-3.5" /> Bereits erledigt – der Zielkunde ist angelegt.
                  </p>
                ) : activeExit.items.length === 0 ? (
                  <p className="text-xs text-gray-400">Keine Exit-Kriterien definiert.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeExit.items.map((item) => (
                      <label
                        key={item.k}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-gray-200 bg-white ${item.auto ? 'cursor-default' : 'cursor-pointer hover:bg-gray-50'}`}
                      >
                        <input
                          type="checkbox"
                          checked={item.met}
                          disabled={item.auto}
                          onChange={() => { if (!item.auto) toggleCheck(activeStep, item.k) }}
                          className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className={`text-sm ${item.met ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{item.t}</span>
                        {item.auto && (
                          <span className="ml-auto text-[10px] font-medium uppercase tracking-wide text-gray-400">automatisch</span>
                        )}
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Schritt-Formular */}
              {fields.length > 0 && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {fields.map((field) => (
                    <div key={field.key} className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        {field.label}{field.required && <span className="text-red-500"> *</span>}
                      </label>
                      {field.type === 'textarea' ? (
                        <textarea
                          rows={3}
                          value={fieldValue(field)}
                          onChange={(e) => setFieldValue(field, e.target.value)}
                          className={`${CLS_FIELD} resize-none`}
                        />
                      ) : field.type === 'select' ? (
                        <select value={fieldValue(field)} onChange={(e) => setFieldValue(field, e.target.value)} className={CLS_FIELD}>
                          <option value="">-- wählen --</option>
                          {(field.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : field.type === 'service' ? (
                        <select value={fieldValue(field)} onChange={(e) => setFieldValue(field, e.target.value)} className={CLS_FIELD}>
                          <option value="">-- Dienstleistung wählen --</option>
                          {services.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}{s.category ? ` · ${s.category}` : ''}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={field.type === 'number' ? 'number' : isDateTimeField(field) ? 'datetime-local' : field.type === 'date' ? 'date' : 'text'}
                          value={fieldValue(field)}
                          onChange={(e) => setFieldValue(field, e.target.value)}
                          className={CLS_FIELD}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Aktionen */}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Speichern
                </button>
                <button
                  onClick={handleSaveAndNext}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                  {advanceTarget
                    ? (isAtCreation ? 'Speichern und starten' : `Speichern und weiter zu ${advanceTarget.label || advanceTarget.title}`)
                    : 'Speichern'}
                </button>
                <button
                  onClick={handlePark}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50"
                >
                  Parken
                </button>
              </div>
            </div>
          </div>

          {/* ── Rechte Spalte ──────────────────────────────────────────── */}
          <div className="space-y-4">
            {/* KI-Assistent */}
            <div className="bg-gradient-to-b from-indigo-50/60 to-white rounded-xl border border-indigo-100 p-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
                <h3 className="text-sm font-semibold text-gray-900">KI-Assistent</h3>
              </div>
              {activeStep && (
                <p className="text-[11px] text-gray-500 mb-2">Passend zu „{activeStep.title}“</p>
              )}
              <div className="grid grid-cols-1 gap-1.5">
                {aiActions.map((a) => {
                  const Icon = a.Icon
                  return (
                    <button
                      key={`${a.endpoint}-${a.mode || ''}-${a.label}`}
                      type="button"
                      onClick={() => runAi(a.endpoint, a.mode)}
                      disabled={aiLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50"
                    >
                      <Icon className="w-3.5 h-3.5 text-indigo-500" /> {a.label}
                    </button>
                  )
                })}
              </div>
              {aiLoading && (
                <div className="mt-3 flex items-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> KI erzeugt den Entwurf …
                </div>
              )}
              {aiError && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{aiError}</div>
              )}
              {aiText && !aiLoading && (
                <div className="mt-3">
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200 bg-white p-2.5 text-xs text-gray-800">
                    <FormattedText text={aiText} />
                  </div>
                  <button type="button" onClick={() => copy(aiText)} className="mt-2 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
                    <Copy className="w-3 h-3" /> Kopieren
                  </button>
                </div>
              )}
            </div>

            {/* Kontakt per E-Mail – in Schritten mit E-Mail-Versand */}
            {activeStep && EMAIL_STEPS.has(activeStep.slug) && (
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <h3 className="text-sm font-semibold text-gray-900 mb-2">E-Mail senden</h3>
                <p className="text-[11px] text-gray-500 mb-2 truncate">
                  {target.contactEmail ? `An: ${target.contactEmail}` : 'Keine E-Mail-Adresse hinterlegt.'}
                </p>
                <button
                  type="button"
                  onClick={openOutlookEmail}
                  disabled={blocked || !target.contactEmail}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  <Mail className="w-4 h-4" /> In Outlook öffnen
                </button>
                {!aiText && !blocked && (
                  <p className="mt-2 text-[11px] text-gray-500">Tipp: Über den KI-Assistenten einen Entwurf erzeugen – er wird übernommen.</p>
                )}
                {blocked && <p className="mt-2 text-[11px] text-red-600">Kontaktsperre – kein E-Mail-Versand.</p>}
              </div>
            )}

            {/* Vorlagen – nur in Schritten, die sie brauchen (und wenn welche vorhanden sind) */}
            {templates.length > 0 && showTemplatesForStep(activeStep) && (
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <h3 className="text-sm font-semibold text-gray-900 mb-2">Vorlagen</h3>
                <ul className="space-y-1.5">
                  {templates.map((tpl) => (
                    <li key={tpl.id} className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-2.5 py-1.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-gray-800 truncate">{tpl.name}</p>
                        <p className="text-[11px] text-gray-400">{tpl.channel}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copy(fillTemplate(tpl.body, target))}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 shrink-0"
                      >
                        <Copy className="w-3 h-3" /> Kopieren
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Aktivität erfassen */}
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-2">Aktivität erfassen</h3>
              <form onSubmit={submitActivity} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={blocked ? 'Note' : actForm.type}
                    onChange={(e) => setActForm((f) => ({ ...f, type: e.target.value }))}
                    disabled={blocked}
                    className={CLS_FIELD}
                  >
                    {ACTIVITY_TYPES.map((t) => (
                      <option key={t.key} value={t.key} disabled={blocked && t.key !== 'Note'}>{t.label}</option>
                    ))}
                  </select>
                  <input
                    type="datetime-local"
                    value={actForm.date}
                    onChange={(e) => setActForm((f) => ({ ...f, date: e.target.value }))}
                    className={CLS_FIELD}
                  />
                </div>
                {blocked && <p className="text-[11px] text-red-600">Kontaktsperre – nur interne Notizen erlaubt.</p>}
                {!blocked && actForm.type === 'Call' && callAttempts >= 3 && (
                  <p className="text-[11px] text-red-600">Maximal drei Anrufversuche erreicht.</p>
                )}
                <textarea
                  rows={2}
                  value={actForm.summary}
                  onChange={(e) => setActForm((f) => ({ ...f, summary: e.target.value }))}
                  placeholder="Notiz / Gesprächsergebnis"
                  className={`${CLS_FIELD} resize-none`}
                />
                <input
                  type="text"
                  value={actForm.nextSteps}
                  onChange={(e) => setActForm((f) => ({ ...f, nextSteps: e.target.value }))}
                  placeholder="Nächster Schritt (optional)"
                  className={CLS_FIELD}
                />
                <button
                  type="submit"
                  disabled={loggingActivity || (!blocked && actForm.type === 'Call' && callAttempts >= 3)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {loggingActivity ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Speichern
                </button>
              </form>
            </div>

            {/* Verlauf */}
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <div className="flex items-center gap-2 mb-2">
                <h3 className="text-sm font-semibold text-gray-900">Verlauf</h3>
                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600">{activities.length}</span>
              </div>
              {activities.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-6">Noch keine Aktivitäten</p>
              ) : (
                <ul className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                  {activities.map((a) => {
                    const meta = activityMeta(a.type)
                    const Icon = meta.Icon
                    return (
                      <li key={a.id} className="flex gap-2.5">
                        <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${meta.cls}`}>
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-semibold text-gray-800">{meta.label}</span>
                            <span className="text-[11px] text-gray-400 tabular-nums shrink-0">{formatDate(a.date)}</span>
                          </div>
                          {a.summary && <p className="text-xs text-gray-600 mt-0.5 line-clamp-2 whitespace-pre-line">{a.summary}</p>}
                          {a.nextSteps && (
                            <p className="mt-0.5 text-[11px] text-blue-700 flex items-start gap-1">
                              <ArrowRight className="w-3 h-3 mt-0.5 shrink-0" />
                              <span>{a.nextSteps}</span>
                            </p>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function OverviewPanel({
  target, activities, overall, steps, stages, stepsByStage, ctx,
  currentStep, nextStepText, nextStepDue, onOpenStep,
}) {
  const lastActivity = activities[0]?.date
  const currentOrder = currentStep ? (currentStep.order || 0) : 0
  const isDone = (step) => (step?.order || 0) < currentOrder
  const kpis = [
    { label: 'Status', value: target.status || '—' },
    { label: 'Angebotswert', value: target.offerValue != null ? formatCurrency(target.offerValue) : '—' },
    { label: 'Anrufe', value: target.callAttempts ?? 0 },
    { label: 'Letzte Aktivität', value: lastActivity ? formatDate(lastActivity) : '—' },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{k.label}</p>
            <p className="mt-1 text-base font-bold text-gray-900 truncate">{k.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-gray-900">Gesamtfortschritt</h2>
          <span className="text-xs text-gray-500 tabular-nums">{overall.done}/{overall.total} · {overall.percent} %</span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-gray-100 overflow-hidden">
          <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${overall.percent}%` }} />
        </div>
        <div className="mt-4 space-y-2">
          {stages.map((stage) => {
            const stageSteps = (stepsByStage?.get(stage.key) || []).filter((s) => !isCreationStep(s))
            if (!stageSteps.length) return null
            const done = stageSteps.filter((s) => isDone(s)).length
            const total = stageSteps.length
            const pct = total ? Math.round((done / total) * 100) : 0
            return (
              <div key={stage.key}>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-medium text-gray-700">{stage.label}</span>
                  <span className="text-gray-400 tabular-nums">{done}/{total}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full rounded-full bg-blue-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Nächster Schritt</p>
          <p className="mt-1 text-sm font-semibold text-gray-900">{nextStepText || '—'}</p>
          {nextStepDue && <p className="text-xs text-gray-500 mt-0.5">fällig {formatDate(nextStepDue)}</p>}
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Aktueller Schritt</p>
          <p className="mt-1 text-sm font-semibold text-gray-900">{currentStep?.title || currentStep?.label || '—'}</p>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Letzte Aktivitäten</h3>
        {activities.length === 0 ? (
          <p className="text-sm text-gray-400 py-4 text-center">Noch keine Aktivitäten</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {activities.slice(0, 5).map((a) => {
              const meta = activityMeta(a.type)
              return (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="text-xs text-gray-700 truncate">{meta.label}{a.summary ? ` · ${a.summary}` : ''}</span>
                  <span className="text-[11px] text-gray-400 tabular-nums shrink-0">{formatDate(a.date)}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* Schnellzugriff auf offene Schritte */}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Schritte</h3>
        <div className="flex flex-wrap gap-1.5">
          {steps.map((step) => {
            const p = stepProgress(step, ctx)
            const complete = isDone(step)
            return (
              <button
                key={step.slug || step.status}
                onClick={() => onOpenStep(step.slug)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] ${
                  complete ? 'border-green-200 bg-green-50 text-green-700' : 'border-gray-200 bg-white text-gray-700 hover:border-blue-300'
                }`}
                title={step.title || step.label}
              >
                <span className="tabular-nums">{p.done}/{p.total}</span>
                <span className="truncate max-w-[8rem]">{step.label || step.title}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
