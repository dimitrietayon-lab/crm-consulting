'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, Linkedin, Mail, ExternalLink, Send, Search, Plus, Copy, Pencil, Trash2, X, Sparkles } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '@/lib/api'
import { formatDate } from '@/lib/utils'
import { getUser } from '@/lib/auth'
import { getSprintSettings } from '@/lib/acquisitionSettings'
import { getPipelineForTarget } from '@/lib/pipeline'
import { usePipeline } from '@/lib/usePipeline'
import { flagStatuses, isStatusSelectable, stepBySlug } from '@/lib/pipelineLogic'
import AiModal from '@/components/acquisition/AiModal'

const CHANNELS = ['E-Mail', 'LinkedIn', 'Telefon']

// Optionen und Farben für den LinkedIn-Outreach-Status (Tracking).
const LI_STATUS_OPTIONS = [
  { value: '', label: '— kein Status —' },
  { value: 'gesendet', label: 'Gesendet' },
  { value: 'angenommen', label: 'Angenommen' },
  { value: 'geantwortet', label: 'Geantwortet' },
  { value: 'abgelehnt', label: 'Abgelehnt' },
]
const LI_STATUS_STYLE = {
  gesendet: 'bg-sky-50 text-sky-700 border-sky-100',
  angenommen: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  geantwortet: 'bg-blue-50 text-blue-700 border-blue-100',
  abgelehnt: 'bg-red-50 text-red-700 border-red-100',
}

// Kanonische Early-Status, falls ein Workflow (noch) keine isEarly-Flags liefert.
const EARLY_FALLBACK = ['offen', 'recherchiert', 'vernetzt', 'kontaktiert']

const PLACEHOLDERS = ['{unternehmen}', '{ansprechpartner}', '{segment}', '{ort}', '{datum}']

const CLS_INPUT = 'w-full border border-gray-300 rounded-md px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500'

const EMPTY_TEMPLATE = { name: '', channel: 'E-Mail', subject: '', body: '', notes: '', active: true, isDraft: false }

const TABS = [
  { key: 'outreach', label: 'LinkedIn-Outreach' },
  { key: 'templates', label: 'Vorlagen' },
]

// Status nach dem Senden einer LinkedIn-Anfrage: nur vorwärts auf den
// "vernetzt"-Schritt (stabiler Slug) setzen, wenn der Workflow den direkten
// Wechsel erlaubt. Sonst bleibt der Status unverändert und es wird nur die
// Aktivität protokolliert (kein Rückschritt bei bereits weiter fortgeschrittenen Zielkunden).
function linkedInNextStatus(target, pipeline) {
  const connected = stepBySlug('vernetzt', pipeline)
  if (!connected || target.status === connected.status) return null
  const currentIdx = pipeline.statuses.indexOf(target.status)
  const connectedIdx = pipeline.statuses.indexOf(connected.status)
  if (currentIdx < 0 || connectedIdx < 0 || currentIdx >= connectedIdx) return null
  return isStatusSelectable(target.status, connected.status, pipeline) ? connected.status : null
}

// Platzhalter einer Vorlage mit Zielkundendaten füllen.
function fillTemplate(text, target) {
  const values = {
    unternehmen: target?.companyName || '',
    ansprechpartner: target?.contactName || '',
    segment: target?.segment || '',
    ort: target?.location || '',
    datum: new Date().toLocaleDateString('de-DE'),
  }
  return String(text || '').replace(
    /\{(unternehmen|ansprechpartner|segment|ort|datum)\}/gi,
    (_, key) => values[key.toLowerCase()] ?? ''
  )
}

// Normalisiert ein hinterlegtes LinkedIn-Profil zu einer öffnbaren URL.
function linkedInUrl(value) {
  if (!value) return null
  const v = value.trim()
  if (/^https?:\/\//i.test(v)) return v
  if (v.startsWith('linkedin.com')) return `https://${v}`
  if (v.startsWith('/')) return `https://www.linkedin.com${v}`
  return `https://www.linkedin.com/in/${v.replace(/^\/+/, '')}`
}

function mailtoUrl(to, subject, body) {
  const params = []
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`)
  if (body) params.push(`body=${encodeURIComponent(body)}`)
  return `mailto:${to}${params.length ? `?${params.join('&')}` : ''}`
}

// Personen-Suche auf LinkedIn, wenn kein Profil-Link hinterlegt ist.
function linkedInSearchUrl(target) {
  const keywords = [target?.companyName, target?.contactName].filter(Boolean).join(' ')
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords)}`
}

// Follow-up fällig: Einladung gesendet, aber seit > 7 Tagen keine Reaktion.
function isFollowUpDue(target, days = 7) {
  if (target?.linkedinStatus !== 'gesendet' || !target?.linkedinInvitedAt) return false
  return Date.now() - new Date(target.linkedinInvitedAt).getTime() > days * 86400000
}

// „Anfrage vorbereiten": Vorlage wählen, Platzhalter füllen, Nachricht
// kopieren bzw. im LinkedIn-Profil/E-Mail-Programm öffnen und anschließend
// als gesendet protokollieren (Aktivität + Statuswechsel + Vorlagen-Nutzung).
function ComposeModal({ target, templates, onClose, onLogged }) {
  const [channel, setChannel] = useState('LinkedIn')
  const [templateId, setTemplateId] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [logging, setLogging] = useState(false)

  // Alle Vorlagen (auch Entwürfe/inaktive, entsprechend gekennzeichnet),
  // gruppiert nach Kanal – so erscheinen E-Mail- UND LinkedIn-Vorlagen im Dialog.
  const byChannel = useMemo(() => {
    const map = { LinkedIn: [], 'E-Mail': [], Telefon: [] }
    for (const t of templates) {
      ;(map[t.channel] || (map[t.channel] = [])).push(t)
    }
    return map
  }, [templates])

  const liUrl = linkedInUrl(target.contactLinkedIn)
  const email = target.contactEmail || null

  // Kanalwechsel: passende Vorlagen neu laden, Felder zurücksetzen.
  function changeChannel(next) {
    setChannel(next)
    setTemplateId('')
    setSubject('')
    setMessage('')
  }

  function applyTemplate(id) {
    setTemplateId(id)
    if (!id) return
    const tpl = Object.values(byChannel).flat().find((t) => t.id === id)
    if (!tpl) return
    // Kanal automatisch auf den der Vorlage umstellen (E-Mail ↔ LinkedIn).
    if (tpl.channel !== channel) setChannel(tpl.channel)
    setSubject(tpl.subject ? fillTemplate(tpl.subject, target) : '')
    setMessage(fillTemplate(tpl.body, target))
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      toast.success('Nachricht kopiert')
    } catch {
      toast.error('Kopieren nicht möglich')
    }
  }

  function openLinkedIn() {
    if (!liUrl) { toast.error('Kein LinkedIn-Profil hinterlegt'); return }
    window.open(liUrl, '_blank', 'noopener,noreferrer')
  }

  function openMail() {
    if (!email) { toast.error('Keine E-Mail-Adresse hinterlegt'); return }
    window.location.href = mailtoUrl(email, subject, message)
  }

  async function logSent() {
    setLogging(true)
    const type = channel === 'E-Mail' ? 'Email' : channel === 'LinkedIn' ? 'LinkedIn' : 'Call'
    const summary = `[${channel}] ${subject ? `Betreff: ${subject} · ` : ''}${message || 'Kontaktanfrage gesendet'}`.slice(0, 2000)
    const ok = await onLogged({ type, channel, summary, templateId: templateId || null })
    if (!ok) setLogging(false)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
        <div className="relative bg-white rounded-xl shadow-xl w-full max-w-lg p-6 z-10">
          <div className="flex items-start justify-between mb-4 gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-gray-900">Anfrage vorbereiten</h2>
              <p className="text-xs text-gray-500 truncate">
                {target.companyName}{target.contactName ? ` · ${target.contactName}` : ''}
              </p>
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 shrink-0">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Kanal</label>
              <div className="grid grid-cols-3 gap-1.5">
                {CHANNELS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => changeChannel(c)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      channel === c
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-gray-200 bg-white text-gray-600 hover:border-blue-300'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Vorlage (optional)</label>
              <select value={templateId} onChange={(e) => applyTemplate(e.target.value)} className={CLS_INPUT}>
                <option value="">— freie Nachricht —</option>
                {Object.entries(byChannel)
                  .filter(([, list]) => list.length > 0)
                  .map(([ch, list]) => (
                    <optgroup key={ch} label={ch}>
                      {list.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}{t.isDraft ? ' (Entwurf)' : t.active === false ? ' (inaktiv)' : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </select>
              {Object.values(byChannel).every((list) => list.length === 0) && (
                <p className="text-[11px] text-amber-600 mt-1">
                  Keine Vorlagen geladen – unter „Vorlagen“ anlegen bzw. Entwürfe freigeben.
                </p>
              )}
            </div>

            {channel === 'E-Mail' && (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Betreff</label>
                <input value={subject} onChange={(e) => setSubject(e.target.value)} className={CLS_INPUT} />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Nachricht</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={7}
                className={`${CLS_INPUT} resize-none`}
                placeholder="Nachrichtentext …"
              />
            </div>

            <div className="text-[11px] text-gray-500">
              {channel === 'LinkedIn' && (liUrl
                ? <span>Profil: <span className="text-blue-700 break-all">{liUrl}</span></span>
                : <span className="text-amber-600">Kein LinkedIn-Profil hinterlegt – <a href={linkedInSearchUrl(target)} target="_blank" rel="noopener noreferrer" className="underline hover:text-amber-700">auf LinkedIn suchen</a>.</span>)}
              {channel === 'E-Mail' && (email
                ? <span>E-Mail: <span className="text-blue-700">{email}</span></span>
                : <span className="text-amber-600">Keine E-Mail-Adresse am Zielkunden hinterlegt.</span>)}
              {channel === 'Telefon' && <span>Telefonische Kontaktaufnahme – Nachricht dient als Gesprächsleitfaden.</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-4 mt-4 border-t border-gray-100">
            <button type="button" onClick={copy} disabled={!message} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50">
              <Copy className="w-3.5 h-3.5" /> Kopieren
            </button>
            {channel === 'LinkedIn' && (liUrl ? (
              <button type="button" onClick={openLinkedIn} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-100 rounded-md hover:bg-sky-100">
                <ExternalLink className="w-3.5 h-3.5" /> LinkedIn öffnen
              </button>
            ) : (
              <a href={linkedInSearchUrl(target)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-100 rounded-md hover:bg-sky-100">
                <Search className="w-3.5 h-3.5" /> Auf LinkedIn suchen
              </a>
            ))}
            {channel === 'E-Mail' && (
              <button type="button" onClick={openMail} disabled={!email} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-100 rounded-md hover:bg-blue-100 disabled:opacity-50">
                <Mail className="w-3.5 h-3.5" /> E-Mail öffnen
              </button>
            )}
            <button
              type="button"
              onClick={logSent}
              disabled={logging}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" /> {logging ? 'Speichern…' : 'Als gesendet protokollieren'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function TemplateModal({ template, onClose, onSaved }) {
  const [form, setForm] = useState(template || EMPTY_TEMPLATE)
  const [saving, setSaving] = useState(false)

  function set(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function save(e) {
    e.preventDefault()
    if (!form.name.trim() || !form.body.trim()) {
      toast.error('Name und Text sind erforderlich')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name,
        channel: form.channel,
        subject: form.subject || null,
        body: form.body,
        notes: form.notes || null,
        active: form.active,
        isDraft: form.isDraft === true,
      }
      const saved = form.id
        ? await api.put(`/acquisition-outreach/templates/${form.id}`, payload)
        : await api.post('/acquisition-outreach/templates', payload)
      toast.success(form.id ? 'Vorlage aktualisiert' : 'Vorlage angelegt')
      onSaved(saved)
      onClose()
    } catch (err) {
      toast.error(err.message || 'Fehler beim Speichern')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
        <div className="relative bg-white rounded-xl shadow-xl w-full max-w-lg p-6 z-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-gray-900">{form.id ? 'Vorlage bearbeiten' : 'Neue Vorlage'}</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Bezeichnung</label>
                <input value={form.name} onChange={(e) => set('name', e.target.value)} className={CLS_INPUT} required />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Kanal</label>
                <select value={form.channel} onChange={(e) => set('channel', e.target.value)} className={CLS_INPUT}>
                  {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Betreff (optional)</label>
              <input value={form.subject || ''} onChange={(e) => set('subject', e.target.value)} className={CLS_INPUT} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Text</label>
              <textarea
                value={form.body}
                onChange={(e) => set('body', e.target.value)}
                rows={8}
                className={`${CLS_INPUT} resize-none`}
                required
              />
              <div className="flex flex-wrap gap-1 mt-2">
                {PLACEHOLDERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => set('body', `${form.body}${p}`)}
                    className="px-1.5 py-0.5 text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-100 rounded hover:bg-blue-100"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Notiz (optional)</label>
              <input value={form.notes || ''} onChange={(e) => set('notes', e.target.value)} className={CLS_INPUT} />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={form.active !== false && form.isDraft !== true}
                onChange={(e) => setForm((prev) => ({ ...prev, active: e.target.checked, ...(e.target.checked ? { isDraft: false } : {}) }))}
              />
              Aktiv
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={form.isDraft === true}
                onChange={(e) => setForm((prev) => ({ ...prev, isDraft: e.target.checked, ...(e.target.checked ? { active: false } : {}) }))}
              />
              Entwurf (noch nicht freigegeben)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50">
                Abbrechen
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50">
                {saving ? 'Speichern…' : 'Speichern'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

export default function SprintOutreachPage() {
  const router = useRouter()
  const pipeline = usePipeline()
  const [tab, setTab] = useState('outreach')
  const [targets, setTargets] = useState([])
  const [activities, setActivities] = useState([])
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [channelFilter, setChannelFilter] = useState('')
  const [quota, setQuota] = useState(75)
  const [editing, setEditing] = useState(null) // template form (null = closed)
  const [aiTarget, setAiTarget] = useState('')
  const [aiOpen, setAiOpen] = useState(false)
  const [composing, setComposing] = useState(null) // Zielkunde im „Anfrage vorbereiten“-Modal
  const [liSummary, setLiSummary] = useState(null) // LinkedIn-Tracking-Kennzahlen
  const [updatingLi, setUpdatingLi] = useState(null) // id des Zielkunden, dessen Status gerade gespeichert wird

  const fetchAll = useCallback(async () => {
    setLoading(true)
    // Einzeln absichern: fällt z. B. der Vorlagen-Abruf aus (fehlende Migration),
    // sollen die Zielkunden trotzdem geladen werden.
    const [targetsRes, activitiesRes, templatesRes, liSummaryRes] = await Promise.allSettled([
      api.get('/acquisition'),
      api.get('/activities?onlySprint=true&type=LinkedIn&limit=1000'),
      api.get('/acquisition-outreach/templates'),
      api.get('/acquisition-linkedin/summary'),
    ])
    if (targetsRes.status === 'fulfilled' && Array.isArray(targetsRes.value)) {
      setTargets(targetsRes.value)
    } else {
      setTargets([])
      toast.error('Zielkunden konnten nicht geladen werden')
    }
    setActivities(activitiesRes.status === 'fulfilled' && Array.isArray(activitiesRes.value) ? activitiesRes.value : [])
    if (templatesRes.status === 'fulfilled' && Array.isArray(templatesRes.value)) {
      setTemplates(templatesRes.value)
    } else {
      setTemplates([])
      toast.error(`Vorlagen konnten nicht geladen werden${templatesRes.reason?.message ? `: ${templatesRes.reason.message}` : ''}`)
    }
    setLiSummary(liSummaryRes.status === 'fulfilled' ? liSummaryRes.value : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    setQuota(getSprintSettings().linkedinQuota)
    fetchAll()
  }, [fetchAll])

  const linkedinByTarget = useMemo(() => {
    const map = {}
    for (const a of activities) {
      if (!a.acquisitionTargetId) continue
      if (!map[a.acquisitionTargetId] || new Date(a.date) > new Date(map[a.acquisitionTargetId])) {
        map[a.acquisitionTargetId] = a.date
      }
    }
    return map
  }, [activities])

  // Wochenquote ist eine persönliche Kennzahl → nur eigene Anfragen zählen.
  const weeklyCount = useMemo(() => {
    const cutoff = Date.now() - 7 * 86400000
    const userId = getUser()?.id || null
    return activities.filter(
      (a) => new Date(a.date).getTime() >= cutoff && (!userId || a.createdById === userId)
    ).length
  }, [activities])

  // Zielkunden auf Basis ihres eigenen Workflows (target.pipelineId → Kampagne → Default)
  // filtern, damit auch abweichend konfigurierte Pipelines korrekt erscheinen.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const earlyFor = (target) => {
      const list = flagStatuses(getPipelineForTarget(target), 'early')
      return list.length ? list : EARLY_FALLBACK
    }
    return targets
      .filter((t) => earlyFor(t).includes(t.status))
      .filter((t) => !priorityFilter || t.priority === priorityFilter)
      .filter((t) => !q || t.companyName.toLowerCase().includes(q))
      .sort((a, b) => String(a.priority || '9').localeCompare(String(b.priority || '9')))
  }, [targets, priorityFilter, search, pipeline])

  const visibleTemplates = useMemo(
    () => (channelFilter ? templates.filter((t) => t.channel === channelFilter) : templates),
    [templates, channelFilter]
  )

  const refreshLiSummary = useCallback(async () => {
    try {
      setLiSummary(await api.get('/acquisition-linkedin/summary'))
    } catch {
      // Kennzahlen sind optional – ein Fehler darf die Seite nicht blockieren.
    }
  }, [])

  // LinkedIn-Outreach-Status eines Zielkunden setzen (null = zurücksetzen).
  async function updateLinkedInStatus(target, status) {
    if (!target || (status || '') === (target.linkedinStatus || '')) return
    setUpdatingLi(target.id)
    try {
      const updated = await api.put(`/acquisition-linkedin/${target.id}`, { status: status || null })
      setTargets((prev) => prev.map((t) => (t.id === target.id ? { ...t, ...updated } : t)))
      refreshLiSummary()
      toast.success(status ? 'LinkedIn-Status gespeichert' : 'LinkedIn-Status zurückgesetzt')
    } catch (err) {
      toast.error(err.message || 'LinkedIn-Status konnte nicht gespeichert werden')
    } finally {
      setUpdatingLi(null)
    }
  }

  // Nach dem Senden einer LinkedIn-Anfrage Tracking-Status „gesendet" setzen,
  // ohne bereits erhaltene Antworten (angenommen/geantwortet) zu überschreiben.
  async function markLinkedInSent(target) {
    const current = (target?.linkedinStatus || '').toLowerCase()
    if (current === 'gesendet' || current === 'angenommen' || current === 'geantwortet') return
    try {
      const updated = await api.put(`/acquisition-linkedin/${target.id}`, { status: 'gesendet' })
      setTargets((prev) => prev.map((t) => (t.id === target.id ? { ...t, ...updated } : t)))
      refreshLiSummary()
    } catch {
      // Best effort – die Aktivität ist bereits protokolliert.
    }
  }

  async function sendRequest(target, opts = {}) {
    const { type = 'LinkedIn', channel = 'LinkedIn', summary = 'LinkedIn-Kontaktanfrage gesendet', templateId = null } = opts
    try {
      const activity = await api.post(`/acquisition/${target.id}/activities`, {
        type,
        channel,
        date: new Date().toISOString(),
        summary,
        ...(templateId ? { outreachTemplateId: templateId } : {}),
      })
      // Die Liste ist auf LinkedIn-Anfragen gefiltert (Wochenquote) – andere
      // Kanäle werden nur protokolliert, nicht in diesen State übernommen.
      if (channel === 'LinkedIn') setActivities((prev) => [activity, ...prev])

      // Statuswechsel + LinkedIn-Tracking nur für LinkedIn.
      if (channel === 'LinkedIn') {
        const nextStatus = linkedInNextStatus(target, getPipelineForTarget(target))
        if (nextStatus) {
          // activityLogged verhindert die zusätzliche automatische Statuswechsel-Aktivität.
          const updated = await api.put(`/acquisition/${target.id}`, { status: nextStatus, activityLogged: true })
          setTargets((prev) => prev.map((t) => (t.id === target.id ? { ...t, ...updated } : t)))
        }
        await markLinkedInSent(target)
      }

      if (templateId) {
        api.post(`/acquisition-outreach/templates/${templateId}/use`, {})
          .then((updated) => setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t))))
          .catch(() => {})
      }
      toast.success('Anfrage protokolliert')
      return true
    } catch (err) {
      toast.error(err.message || 'Fehler beim Protokollieren')
      return false
    }
  }

  async function removeTemplate(tpl) {
    if (!window.confirm(`Vorlage „${tpl.name}“ löschen?`)) return
    try {
      await api.delete(`/acquisition-outreach/templates/${tpl.id}`)
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id))
      toast.success('Vorlage gelöscht')
    } catch (err) {
      toast.error(err.message || 'Fehler beim Löschen')
    }
  }

  async function releaseTemplate(tpl) {
    try {
      const updated = await api.put(`/acquisition-outreach/templates/${tpl.id}`, { isDraft: false, active: true })
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? updated : t)))
      toast.success('Entwurf freigegeben')
    } catch (err) {
      toast.error(err.message || 'Freigeben fehlgeschlagen')
    }
  }

  async function copyTemplate(tpl) {
    try {
      await navigator.clipboard.writeText(tpl.body)
      toast.success('Text kopiert')
    } catch {
      toast.error('Kopieren nicht möglich')
    }
  }

  function onTemplateSaved(saved) {
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === saved.id)
      return exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev]
    })
  }

  const quotaPct = quota > 0 ? Math.min(100, Math.round((weeklyCount / quota) * 100)) : 0

  return (
    <div className="space-y-4">

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => router.push('/akquise')} className="flex items-center gap-1 text-gray-500 hover:text-gray-800 text-sm">
            <ChevronLeft className="w-4 h-4" /> Zurück
          </button>
          <div className="h-5 w-px bg-gray-200" />
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Outreach</h1>
            <p className="text-sm text-gray-500">Kontaktanfragen, Wochenquote und Vorlagen</p>
          </div>
        </div>
        {tab === 'templates' && (
          <button
            onClick={() => setEditing({ ...EMPTY_TEMPLATE })}
            className="flex items-center gap-2 px-4 py-2 text-sm text-white bg-blue-600 rounded-lg hover:bg-blue-700"
          >
            <Plus className="w-4 h-4" /> Neue Vorlage
          </button>
        )}
      </div>

      <div className="flex gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 text-sm -mb-px border-b-2 transition-colors ${
              tab === t.key
                ? 'border-blue-600 text-blue-700 font-medium'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'outreach' && (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Linkedin className="w-4 h-4 text-blue-600" />
                <span className="text-sm font-semibold text-gray-900">Wochenquote</span>
              </div>
              <span className="text-sm text-gray-600">
                <span className="font-bold text-gray-900">{weeklyCount}</span> / {quota} Anfragen
              </span>
            </div>
            <div className="h-2.5 w-full bg-gray-100 rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${quotaPct >= 100 ? 'bg-green-500' : 'bg-blue-500'}`} style={{ width: `${quotaPct}%` }} />
            </div>
            <p className="text-xs text-gray-500 mt-2">
              Ziel: ca. {quota} Anfragen pro Woche, mindestens 50 % an Zielfirmen (Prio 1).
            </p>
          </div>

          {liSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { key: 'gesendet', label: 'Gesendet', value: liSummary.counts?.gesendet || 0, cls: 'text-sky-700' },
                { key: 'angenommen', label: 'Angenommen', value: liSummary.counts?.angenommen || 0, cls: 'text-emerald-700' },
                { key: 'geantwortet', label: 'Geantwortet', value: liSummary.counts?.geantwortet || 0, cls: 'text-blue-700' },
                { key: 'abgelehnt', label: 'Abgelehnt', value: liSummary.counts?.abgelehnt || 0, cls: 'text-red-700' },
              ].map((k) => (
                <div key={k.key} className="bg-white rounded-xl border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">{k.label}</p>
                  <p className={`text-xl font-bold ${k.cls}`}>{k.value}</p>
                </div>
              ))}
              <div className={`rounded-xl border p-3 ${liSummary.followUpDue > 0 ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'}`}>
                <p className="text-xs text-gray-500">Follow-up fällig</p>
                <p className={`text-xl font-bold ${liSummary.followUpDue > 0 ? 'text-amber-700' : 'text-gray-900'}`}>{liSummary.followUpDue || 0}</p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Unternehmen suchen …"
                className="w-64 border border-gray-300 rounded-md pl-9 pr-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white text-gray-700">
              <option value="">Alle Prioritäten</option>
              <option value="1">Prio 1</option>
              <option value="2">Prio 2</option>
              <option value="3">Prio 3</option>
            </select>
            <span className="text-xs text-gray-500">{rows.length} offene Zielkunden</span>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
              </div>
            ) : rows.length === 0 ? (
              <div className="text-center py-12 text-sm text-gray-500">Keine offenen Zielkunden für den Outreach.</div>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="bg-gray-50">
                    {['Unternehmen', 'Priorität', 'Status', 'Letzte Anfrage', 'LinkedIn', ''].map((h) => (
                      <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id} className="border-t border-gray-50 hover:bg-gray-50/60">
                      <td className="px-4 py-2.5">
                        <button onClick={() => router.push(`/akquise/${t.id}`)} className="text-sm font-medium text-gray-900 hover:text-blue-700">
                          {t.companyName}
                        </button>
                        <p className="text-xs text-gray-500">{t.segment}{t.bundesland ? ` · ${t.bundesland}` : ''}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium border ${
                          t.priority === '1' ? 'bg-red-50 text-red-700 border-red-100'
                          : t.priority === '2' ? 'bg-yellow-50 text-yellow-700 border-yellow-100'
                          : 'bg-gray-50 text-gray-600 border-gray-100'
                        }`}>
                          Prio {t.priority}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-sm text-gray-600 capitalize">{t.status}</td>
                      <td className="px-4 py-2.5 text-sm text-gray-600">
                        {linkedinByTarget[t.id] ? formatDate(linkedinByTarget[t.id]) : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            {linkedInUrl(t.contactLinkedIn) ? (
                              <a
                                href={linkedInUrl(t.contactLinkedIn)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="LinkedIn-Profil öffnen"
                                className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline"
                              >
                                <Linkedin className="w-3.5 h-3.5" /> Profil
                              </a>
                            ) : (
                              <a
                                href={linkedInSearchUrl(t)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Auf LinkedIn suchen"
                                className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-sky-700"
                              >
                                <Search className="w-3.5 h-3.5" /> Suchen
                              </a>
                            )}
                            {isFollowUpDue(t) && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-100">
                                Follow-up
                              </span>
                            )}
                          </div>
                          <select
                            value={t.linkedinStatus || ''}
                            onChange={(e) => updateLinkedInStatus(t, e.target.value)}
                            disabled={updatingLi === t.id}
                            className={`text-xs rounded-md border px-2 py-1 bg-white disabled:opacity-50 ${
                              t.linkedinStatus
                                ? LI_STATUS_STYLE[t.linkedinStatus] || 'border-gray-200 text-gray-700'
                                : 'border-gray-200 text-gray-500'
                            }`}
                          >
                            {LI_STATUS_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => setComposing(t)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-100 rounded-md hover:bg-blue-100"
                        >
                          <Send className="w-3.5 h-3.5" /> Anfrage vorbereiten
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {tab === 'templates' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white text-gray-700">
              <option value="">Alle Kanäle</option>
              {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <span className="text-xs text-gray-500">{visibleTemplates.length} Vorlagen</span>
          </div>

          <div className="rounded-xl border border-indigo-100 bg-gradient-to-b from-indigo-50/60 to-white p-4">
            <div className="flex items-center gap-2 mb-1">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-semibold text-gray-900">KI-Textbaustein</h2>
              <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-indigo-600">Entwurf · prüfen</span>
            </div>
            <p className="text-xs text-gray-600 mb-3">Personalisierter E-Mail-Entwurf aus Zielkundendaten (Branche, Paket, letzte Aktivität).</p>
            <div className="flex flex-wrap items-center gap-2">
              <select value={aiTarget} onChange={(e) => setAiTarget(e.target.value)} className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white text-gray-700 min-w-[220px]">
                <option value="">Zielkunde wählen …</option>
                {targets.filter((t) => t.status !== 'kein Interesse').map((t) => (
                  <option key={t.id} value={t.id}>{t.companyName}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!aiTarget) { toast.error('Bitte Zielkunde wählen'); return }
                  setAiOpen(true)
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                <Sparkles className="w-3.5 h-3.5" /> Entwurf erzeugen
              </button>
            </div>
          </div>

          <AiModal
            open={aiOpen}
            kind="email"
            targetId={aiTarget}
            companyName={targets.find((t) => t.id === aiTarget)?.companyName || ''}
            onDraftSaved={() => fetchAll()}
            onClose={() => setAiOpen(false)}
          />

          {visibleTemplates.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
              <p className="text-sm text-gray-500 mb-4">Noch keine Vorlagen angelegt.</p>
              <button
                onClick={() => setEditing({ ...EMPTY_TEMPLATE })}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                <Plus className="w-4 h-4" /> Erste Vorlage anlegen
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {visibleTemplates.map((tpl) => (
                <div key={tpl.id} className="bg-white rounded-xl border border-gray-200 p-4 flex flex-col">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-gray-900 truncate">{tpl.name}</p>
                        <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                          tpl.channel === 'E-Mail' ? 'bg-blue-50 text-blue-700'
                          : tpl.channel === 'LinkedIn' ? 'bg-sky-50 text-sky-700'
                          : 'bg-amber-50 text-amber-700'
                        }`}>
                          {tpl.channel}
                        </span>
                        {tpl.isDraft
                          ? <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-violet-50 text-violet-700">Entwurf</span>
                          : !tpl.active && <span className="px-1.5 py-0.5 rounded text-[11px] bg-gray-100 text-gray-500">inaktiv</span>}
                      </div>
                      {tpl.subject && <p className="text-xs text-gray-600 mt-0.5 truncate">Betreff: {tpl.subject}</p>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {tpl.isDraft && (
                        <button
                          onClick={() => releaseTemplate(tpl)}
                          title="Entwurf freigeben"
                          className="px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-100 rounded hover:bg-emerald-100"
                        >
                          Freigeben
                        </button>
                      )}
                      <button onClick={() => copyTemplate(tpl)} title="Text kopieren" className="p-1.5 text-gray-400 hover:text-gray-700 rounded">
                        <Copy className="w-4 h-4" />
                      </button>
                      <button onClick={() => setEditing(tpl)} title="Bearbeiten" className="p-1.5 text-gray-400 hover:text-blue-700 rounded">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => removeTemplate(tpl)} title="Löschen" className="p-1.5 text-gray-400 hover:text-red-600 rounded">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-gray-600 whitespace-pre-wrap line-clamp-5 flex-1">{tpl.body}</p>
                  <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-50 text-[11px] text-gray-400">
                    <span>{tpl.usageCount || 0}× genutzt</span>
                    <span>{formatDate(tpl.updatedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {editing && (
        <TemplateModal template={editing} onClose={() => setEditing(null)} onSaved={onTemplateSaved} />
      )}

      {composing && (
        <ComposeModal
          target={composing}
          templates={templates}
          onClose={() => setComposing(null)}
          onLogged={async (opts) => {
            const ok = await sendRequest(composing, opts)
            if (ok) setComposing(null)
            return ok
          }}
        />
      )}
    </div>
  )
}
