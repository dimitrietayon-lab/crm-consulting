'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/lib/api'
import toast from 'react-hot-toast'
import {
  Brain, RefreshCw, ThumbsUp, EyeOff, Sparkles,
  FileText, X, CheckCircle, Target, Lightbulb,
  Users, TrendingUp, Shield, ListChecks, Printer,
  ExternalLink, Briefcase, AlertTriangle, ArrowLeft,
} from 'lucide-react'

// ─── Konstanten ───────────────────────────────────────────────────────────────

const CATEGORY_LABELS = {
  'cross-sell':  'Cross-Sell',
  upsell:        'Upsell',
  'new-service': 'Neuer Service',
  renewal:       'Verlängerung',
}

const CATEGORY_COLORS = {
  'cross-sell':  'bg-blue-100 text-blue-800',
  upsell:        'bg-purple-100 text-purple-800',
  'new-service': 'bg-green-100 text-green-800',
  renewal:       'bg-amber-100 text-amber-800',
}

const TRIGGER_LABELS = {
  gap:     'White-Space',
  news:    'Nachrichten',
  renewal: 'Vertragsende',
  nps:     'NPS',
  peer:    'Peers',
  timing:  'Timing',
}

const STATUS_COLORS = {
  new:         'bg-gray-100 text-gray-600',
  interesting: 'bg-green-100 text-green-700',
  ignored:     'bg-red-50 text-red-500',
}

const ROLE_LABELS = {
  topic:  'Fachbeleg',
  timing: 'Anlass — kein Fachbeleg für den Service',
}

// ─── Hilfs-Komponenten ────────────────────────────────────────────────────────

function EvidenceBlock({ opp }) {
  const crm     = opp.scoreBreakdown?.crmEvidence || []
  const sources = Array.isArray(opp.sources) ? opp.sources.filter((s) => s?.url) : []
  const newsFit = opp.scoreBreakdown?.newsFit
  if (!crm.length && !sources.length && !newsFit) return null

  return (
    <div className="mt-3 space-y-2">
      {newsFit === 'none' && (
        <p className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 rounded px-2 py-1.5">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          Keine themenpassende öffentliche Quelle. Der Vorschlag beruht auf CRM-Belegen.
        </p>
      )}
      {crm.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-gray-400 font-medium mb-1">CRM-Belege</p>
          <ul className="space-y-1">
            {crm.map((item, i) => (
              <li key={i} className="text-xs text-gray-600 leading-snug pl-2 border-l-2 border-slate-200">
                {item.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {sources.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-gray-400 font-medium mb-1">Quellen mit Beleg</p>
          <div className="space-y-2">
            {sources.map((s) => (
              <div key={s.url} className="text-xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${s.role === 'topic' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                    {ROLE_LABELS[s.role] || 'Quelle'}
                  </span>
                  <a href={s.url} target="_blank" rel="noopener noreferrer"
                    className="text-blue-600 hover:underline inline-flex items-center gap-1 min-w-0">
                    <ExternalLink size={11} className="shrink-0" />
                    <span className="truncate">{s.title || s.source || s.url}</span>
                  </a>
                </div>
                {s.quote && <p className="mt-0.5 text-gray-500 italic leading-snug">„{s.quote}"</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function ConfidenceBar({ value, breakdown }) {
  const pct   = Math.round((value || 0) * 100)
  const color = pct >= 75 ? 'bg-green-500' : pct >= 50 ? 'bg-amber-400' : 'bg-gray-300'
  const w     = breakdown?.weights || { gap: 0.4, news: 0.3, timing: 0.2, peer: 0.1 }
  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
          <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs text-gray-500 w-8">{pct}%</span>
      </div>
      {breakdown && (
        <p className="text-[10px] text-gray-400 mt-1">
          Score{breakdown.trigger ? ` · ${TRIGGER_LABELS[breakdown.trigger] || breakdown.trigger}` : ''}:
          {' '}Lücke {Math.round((breakdown.gap || 0) * w.gap * 100)}
          {' · '}News {Math.round((breakdown.news || 0) * w.news * 100)}
          {' · '}Timing {Math.round((breakdown.timing || 0) * w.timing * 100)}
          {' · '}Peers {Math.round((breakdown.peer || 0) * w.peer * 100)}
        </p>
      )}
    </div>
  )
}

function ReportSection({ icon: Icon, title, children, className = '' }) {
  return (
    <div className={`rounded-lg border border-gray-100 p-4 ${className}`}>
      <div className="flex items-center gap-2 mb-2">
        <Icon size={15} className="text-blue-600 shrink-0" />
        <h4 className="text-sm font-semibold text-gray-800">{title}</h4>
      </div>
      {children}
    </div>
  )
}

function exportReport(report, opp, accountName) {
  const catLabel    = CATEGORY_LABELS[opp.category] || opp.category
  const serviceName = opp.service?.name || report.service?.name
  const confidence  = Math.round((opp.confidence || 0) * 100)
  const today       = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' })
  const sourceList  = Array.isArray(report.sources) ? report.sources : (Array.isArray(opp.sources) ? opp.sources : [])
  const crmItems    = opp.scoreBreakdown?.crmEvidence || []

  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"/>
<title>${report.title || opp.suggestion}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',Arial,sans-serif;color:#1a1a2e;background:#fff;padding:40px 48px;font-size:13px;line-height:1.6}
.header{border-bottom:3px solid #2563eb;padding-bottom:20px;margin-bottom:28px}
.meta{display:flex;gap:12px;align-items:center;margin-bottom:8px}
.badge{display:inline-block;padding:2px 10px;border-radius:99px;font-size:11px;font-weight:600;background:#dbeafe;color:#1d4ed8}
.conf{font-size:11px;color:#6b7280}
h1{font-size:20px;font-weight:700;color:#111827;margin-bottom:4px}
.account{font-size:12px;color:#6b7280}
.date{font-size:11px;color:#9ca3af;margin-top:4px}
.summary-box{background:#eff6ff;border-left:4px solid #2563eb;border-radius:6px;padding:14px 16px;margin-bottom:20px}
.section{margin-bottom:18px}
.section h3{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#2563eb;margin-bottom:6px}
.section p,.section ol,.section li{color:#374151}
ol{padding-left:18px}ol li{margin-bottom:4px}
.footer{margin-top:40px;border-top:1px solid #e5e7eb;padding-top:12px;font-size:10px;color:#9ca3af;display:flex;justify-content:space-between}
@media print{body{padding:24px 32px}}
</style></head><body>
<div class="header">
  <div class="meta">
    <span class="badge">${catLabel}</span>
    ${serviceName ? `<span class="badge">${serviceName}</span>` : ''}
    <span class="conf">Score: ${confidence}%</span>
  </div>
  <h1>${report.title || opp.suggestion}</h1>
  <p class="account">${accountName}</p>
  <p class="date">Erstellt am ${today}</p>
</div>
${report.summary ? `<div class="summary-box"><p>${report.summary}</p></div>` : ''}
${report.situation ? `<div class="section"><h3>Aktuelle Situation</h3><p>${report.situation}</p></div>` : ''}
${report.opportunity ? `<div class="section"><h3>Opportunity</h3><p>${report.opportunity}</p></div>` : ''}
${report.rationale ? `<div class="section"><h3>Strategische Begründung</h3><p>${report.rationale}</p></div>` : ''}
${report.approach ? `<div class="section"><h3>Ansprachestrategie</h3><p>${report.approach}</p></div>` : ''}
${report.nextSteps?.length ? `<div class="section"><h3>Nächste Schritte</h3><ol>${report.nextSteps.map((s) => `<li>${s}</li>`).join('')}</ol></div>` : ''}
${report.value ? `<div class="section"><h3>Erwarteter Mehrwert</h3><p>${report.value}</p></div>` : ''}
${report.risks ? `<div class="section"><h3>Risiken & Einwände</h3><p>${report.risks}</p></div>` : ''}
${crmItems.length ? `<div class="section"><h3>CRM-Belege</h3><ol>${crmItems.map((c) => `<li>${c.text}</li>`).join('')}</ol></div>` : ''}
${sourceList.length ? `<div class="section"><h3>Quellen</h3><ol>${sourceList.map((s) => `<li><strong>${s.role === 'timing' ? 'Anlass' : 'Fachbeleg'}:</strong> ${s.title || s.url}${s.quote ? ` — „${s.quote}"` : ''}${s.url ? ` (${s.url})` : ''}</li>`).join('')}</ol></div>` : ''}
<div class="footer"><span>CRM Consulting – Vertriebsbericht</span><span>${today}</span></div>
</body></html>`

  const win = window.open('', '_blank')
  win.document.write(html)
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 400)
}

// ─── Report Modal ─────────────────────────────────────────────────────────────

function ReportModal({ opp, accountName, onClose }) {
  const [report,  setReport]  = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.post(`/ai-opportunities/${opp.id}/report`, {})
      .then(setReport)
      .catch((err) => { toast.error(err.message || 'Fehler beim Generieren'); onClose() })
      .finally(() => setLoading(false))
  }, [opp.id])

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">

        <div className="flex items-start justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-blue-600 rounded-lg flex items-center justify-center shrink-0">
              <FileText size={18} className="text-white" />
            </div>
            <div>
              <p className="text-xs text-blue-600 font-medium uppercase tracking-wide">
                {CATEGORY_LABELS[opp.category] || opp.category}
              </p>
              <h3 className="font-semibold text-gray-900 text-sm leading-tight">
                {loading ? 'Bericht wird generiert…' : (report?.title || opp.suggestion)}
              </h3>
              <p className="text-xs text-gray-400">{accountName}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 shrink-0">
            <X size={16} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 py-4 space-y-3">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-gray-400">
              <RefreshCw size={28} className="animate-spin text-blue-400" />
              <p className="text-sm">KI analysiert und erstellt Bericht…</p>
            </div>
          ) : report ? (
            <>
              <div className="flex items-center gap-2">
                <span className={`text-xs px-2 py-0.5 rounded font-medium ${CATEGORY_COLORS[opp.category] || 'bg-gray-100 text-gray-600'}`}>
                  {CATEGORY_LABELS[opp.category] || opp.category}
                </span>
                <span className="text-xs text-gray-500">
                  Score: <strong>{Math.round((opp.confidence || 0) * 100)}%</strong>
                  {opp.scoreBreakdown?.trigger && <> · {TRIGGER_LABELS[opp.scoreBreakdown.trigger] || opp.scoreBreakdown.trigger}</>}
                </span>
                {opp.service?.name && (
                  <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-700">{opp.service.name}</span>
                )}
              </div>

              {report.summary && (
                <ReportSection icon={Sparkles} title="Executive Summary" className="bg-blue-50 border-blue-100">
                  <p className="text-sm text-gray-700 leading-relaxed">{report.summary}</p>
                </ReportSection>
              )}
              {report.situation && (
                <ReportSection icon={Target} title="Aktuelle Situation">
                  <p className="text-sm text-gray-600 leading-relaxed">{report.situation}</p>
                </ReportSection>
              )}
              {report.opportunity && (
                <ReportSection icon={TrendingUp} title="Opportunity">
                  <p className="text-sm text-gray-600 leading-relaxed">{report.opportunity}</p>
                </ReportSection>
              )}
              {report.rationale && (
                <ReportSection icon={Lightbulb} title="Strategische Begründung">
                  <p className="text-sm text-gray-600 leading-relaxed">{report.rationale}</p>
                </ReportSection>
              )}
              {report.approach && (
                <ReportSection icon={Users} title="Ansprachestrategie">
                  <p className="text-sm text-gray-600 leading-relaxed">{report.approach}</p>
                </ReportSection>
              )}
              {report.nextSteps?.length > 0 && (
                <ReportSection icon={ListChecks} title="Nächste Schritte">
                  <ul className="space-y-1.5">
                    {report.nextSteps.map((step, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-gray-600">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center mt-0.5">
                          {i + 1}
                        </span>
                        {step}
                      </li>
                    ))}
                  </ul>
                </ReportSection>
              )}
              {report.value && (
                <ReportSection icon={CheckCircle} title="Erwarteter Mehrwert">
                  <p className="text-sm text-gray-600 leading-relaxed">{report.value}</p>
                </ReportSection>
              )}
              {report.risks && (
                <ReportSection icon={Shield} title="Risiken & Einwände">
                  <p className="text-sm text-gray-600 leading-relaxed">{report.risks}</p>
                </ReportSection>
              )}
              <EvidenceBlock opp={{ ...opp, sources: report.sources || opp.sources, scoreBreakdown: report.scoreBreakdown || opp.scoreBreakdown }} />
            </>
          ) : null}
        </div>

        <div className="px-6 py-3 border-t border-gray-100 bg-gray-50 rounded-b-2xl flex items-center justify-between">
          <button
            onClick={() => exportReport(report, opp, accountName)}
            disabled={!report}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-40"
          >
            <Printer size={14} /> Exportieren / Drucken
          </button>
          <button onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
            Schließen
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Opportunity Card ─────────────────────────────────────────────────────────

function OpportunityCard({ opp, onStatusChange, onDealCreated, onReport }) {
  const [creatingDeal, setCreatingDeal] = useState(false)

  async function createDeal() {
    setCreatingDeal(true)
    try {
      const data = await api.post(`/ai-opportunities/${opp.id}/create-deal`)
      onDealCreated(opp.id, data.opportunity)
      toast.success(data.alreadyExisted ? 'Deal existiert bereits' : 'Deal in der Pipeline angelegt')
    } catch (err) {
      toast.error(err.message || 'Deal konnte nicht angelegt werden')
    } finally {
      setCreatingDeal(false)
    }
  }

  const isIgnored = opp.status === 'ignored'

  return (
    <div className={`bg-white rounded-xl border p-4 transition-opacity ${isIgnored ? 'opacity-40' : 'border-gray-200'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">

          {/* Badges */}
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {opp.category && (
              <span className={`text-xs px-2 py-0.5 rounded font-medium ${CATEGORY_COLORS[opp.category] || 'bg-gray-100 text-gray-600'}`}>
                {CATEGORY_LABELS[opp.category] || opp.category}
              </span>
            )}
            {opp.service?.name && (
              <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                {opp.service.name}
              </span>
            )}
            <span className={`text-xs px-2 py-0.5 rounded ${STATUS_COLORS[opp.status]}`}>
              {opp.status === 'new' ? 'Neu' : opp.status === 'interesting' ? 'Interessant' : 'Ignoriert'}
            </span>
          </div>

          {/* Title + reasoning */}
          <p className="text-sm font-semibold text-gray-900 leading-snug">{opp.suggestion}</p>
          {opp.reasoning && (
            <p className="text-xs text-gray-500 mt-1 leading-relaxed">{opp.reasoning}</p>
          )}

          {/* Confidence */}
          {opp.confidence != null && (
            <div className="mt-2">
              <ConfidenceBar value={opp.confidence} breakdown={opp.scoreBreakdown} />
            </div>
          )}

          <EvidenceBlock opp={opp} />
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-1 shrink-0">
          <button
            onClick={() => onReport(opp)}
            className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-500 transition-colors"
            title="Bericht erstellen"
          >
            <FileText size={15} />
          </button>

          {opp.dealId ? (
            <Link
              href={`/pipeline/${opp.dealId}`}
              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-600 transition-colors"
              title="Deal öffnen"
            >
              <Briefcase size={15} />
            </Link>
          ) : (
            <button
              onClick={createDeal}
              disabled={creatingDeal || isIgnored}
              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-600 disabled:opacity-40 transition-colors"
              title="Als Deal anlegen"
            >
              {creatingDeal ? <RefreshCw size={15} className="animate-spin" /> : <Briefcase size={15} />}
            </button>
          )}

          {opp.status !== 'interesting' && (
            <button
              onClick={() => onStatusChange(opp.id, 'interesting')}
              className="p-1.5 rounded-lg hover:bg-green-50 text-green-600 transition-colors"
              title="Interessant markieren"
            >
              <ThumbsUp size={15} />
            </button>
          )}

          {!isIgnored && (
            <button
              onClick={() => onStatusChange(opp.id, 'ignored')}
              className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 transition-colors"
              title="Ignorieren"
            >
              <EyeOff size={15} />
            </button>
          )}

          {isIgnored && (
            <button
              onClick={() => onStatusChange(opp.id, 'new')}
              className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors"
              title="Wiederherstellen"
            >
              <RefreshCw size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Hauptseite ───────────────────────────────────────────────────────────────

export default function AccountOpportunitiesPage() {
  const { id }   = useParams()
  const router   = useRouter()

  const [account,    setAccount]    = useState(null)
  const [opps,       setOpps]       = useState([])
  const [loading,    setLoading]    = useState(true)
  const [generating, setGenerating] = useState(false)
  const [reportOpp,  setReportOpp]  = useState(null)
  const [filter,     setFilter]     = useState('all') // all | new | interesting | ignored

  const load = useCallback(async () => {
    try {
      const [accData, oppsData] = await Promise.all([
        api.get(`/accounts/${id}`),
        api.get(`/ai-opportunities/${id}`),
      ])
      const acc = accData?.account || accData
      setAccount(acc)
      window.__pageTitle = acc?.companyName || null
      window.dispatchEvent(new CustomEvent('page-title-changed'))
      setOpps(Array.isArray(oppsData) ? oppsData : [])
    } catch {
      toast.error('Fehler beim Laden')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { load() }, [load])

  async function generate() {
    setGenerating(true)
    try {
      const data = await api.post(`/ai-opportunities/${id}/generate`)
      setOpps(data)
      toast.success(`${data.length} Opportunities generiert`)
    } catch (err) {
      toast.error(err.message?.includes('KI') ? 'Keine KI-Verbindung konfiguriert' : err.message || 'Fehler')
    } finally {
      setGenerating(false)
    }
  }

  function handleStatusChange(oppId, status) {
    api.put(`/ai-opportunities/${oppId}/status`, { status })
      .then(() => setOpps((prev) => prev.map((o) => o.id === oppId ? { ...o, status } : o)))
      .catch(() => toast.error('Fehler beim Aktualisieren'))
  }

  function handleDealCreated(oppId, updated) {
    setOpps((prev) => prev.map((o) => o.id === oppId ? { ...o, ...updated } : o))
  }

  const filtered = opps.filter((o) =>
    filter === 'all'  ? true :
    filter === 'active' ? o.status !== 'ignored' :
    o.status === filter
  )

  const counts = {
    all:         opps.length,
    new:         opps.filter((o) => o.status === 'new').length,
    interesting: opps.filter((o) => o.status === 'interesting').length,
    ignored:     opps.filter((o) => o.status === 'ignored').length,
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <>
      {reportOpp && (
        <ReportModal
          opp={reportOpp}
          accountName={account?.companyName || ''}
          onClose={() => setReportOpp(null)}
        />
      )}

      <div className="space-y-5">

        {/* Header */}
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={() => router.push('/ai-opportunities')}
            className="p-2 text-gray-400 hover:text-gray-600 rounded-md hover:bg-gray-100"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center shrink-0">
            <Brain size={20} className="text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{account?.companyName || '—'}</h1>
            <p className="text-sm text-gray-500">
              {account?.institutionType} · KI-Opportunities
            </p>
          </div>
          <button
            onClick={generate}
            disabled={generating}
            className="ml-auto inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
          >
            {generating
              ? <><RefreshCw size={15} className="animate-spin" /> Analysiere Katalog &amp; News…</>
              : <><Sparkles size={15} /> Neu analysieren</>
            }
          </button>
        </div>

        {/* Filter Tabs */}
        {opps.length > 0 && (
          <div className="flex gap-1 bg-gray-100 rounded-lg p-1 w-fit">
            {[
              { id: 'all',         label: `Alle (${counts.all})` },
              { id: 'new',         label: `Neu (${counts.new})` },
              { id: 'interesting', label: `Interessant (${counts.interesting})` },
              { id: 'ignored',     label: `Ignoriert (${counts.ignored})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                  filter === tab.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Opportunities */}
        {opps.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 py-20 text-center">
            <Brain size={40} className="mx-auto mb-3 text-gray-200" />
            <p className="text-gray-500 font-medium">Noch keine Opportunities</p>
            <p className="text-sm text-gray-400 mt-1 mb-5">
              Klicken Sie auf „Neu analysieren" um Opportunities zu generieren
            </p>
            <button
              onClick={generate}
              disabled={generating}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg disabled:opacity-50"
            >
              {generating
                ? <><RefreshCw size={15} className="animate-spin" /> Analysiere…</>
                : <><Sparkles size={15} /> Jetzt analysieren</>
              }
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-gray-400 text-sm">
            Keine Einträge in diesem Filter
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((opp) => (
              <OpportunityCard
                key={opp.id}
                opp={opp}
                onStatusChange={handleStatusChange}
                onDealCreated={handleDealCreated}
                onReport={setReportOpp}
              />
            ))}
          </div>
        )}
      </div>
    </>
  )
}
