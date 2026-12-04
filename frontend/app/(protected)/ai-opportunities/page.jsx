'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '@/lib/api'
import toast from 'react-hot-toast'
import { Brain, Sparkles, RefreshCw, ChevronRight, Building2 } from 'lucide-react'

export default function AiOpportunitiesPage() {
  const router = useRouter()
  const [accounts,    setAccounts]    = useState([])
  const [oppMap,      setOppMap]      = useState({})   // accountId → { total, newCount, interesting, lastAt }
  const [loading,     setLoading]     = useState(true)
  const [generating,  setGenerating]  = useState(null) // accountId being generated
  const [filter,      setFilter]      = useState('')

  useEffect(() => {
    Promise.all([
      api.get('/accounts'),
      api.get('/ai-opportunities'),
    ])
      .then(([accData, opps]) => {
        const accs = accData?.accounts || accData || []
        setAccounts(Array.isArray(accs) ? accs : [])

        // Build per-account stats
        const map = {}
        for (const opp of (Array.isArray(opps) ? opps : [])) {
          const aid = opp.accountId
          if (!map[aid]) map[aid] = { total: 0, newCount: 0, interesting: 0, lastAt: null }
          map[aid].total++
          if (opp.status === 'new')         map[aid].newCount++
          if (opp.status === 'interesting') map[aid].interesting++
          if (!map[aid].lastAt || opp.generatedAt > map[aid].lastAt) {
            map[aid].lastAt = opp.generatedAt
          }
        }
        setOppMap(map)
      })
      .catch(() => toast.error('Fehler beim Laden'))
      .finally(() => setLoading(false))
  }, [])

  async function handleGenerate(e, account) {
    e.stopPropagation()
    setGenerating(account.id)
    try {
      await api.post(`/ai-opportunities/${account.id}/generate`)
      router.push(`/ai-opportunities/${account.id}`)
    } catch (err) {
      toast.error(err.message?.includes('KI') ? 'Keine KI-Verbindung konfiguriert' : 'Fehler beim Analysieren')
      setGenerating(null)
    }
  }

  const filtered = accounts.filter((a) =>
    a.companyName.toLowerCase().includes(filter.toLowerCase())
  )

  // Global KPIs
  const totalNew         = Object.values(oppMap).reduce((s, v) => s + v.newCount, 0)
  const totalInteresting = Object.values(oppMap).reduce((s, v) => s + v.interesting, 0)
  const accountsWithOpps = Object.keys(oppMap).length

  return (
    <div className="space-y-5">

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">KI-Opportunities</h1>
        <p className="text-sm text-gray-500">Automatisch erkannte Verkaufschancen je Account</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white rounded-lg border border-gray-200 p-3 flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-blue-600" />
          </div>
          <div>
            <p className="text-xs text-gray-500">Mit Opportunities</p>
            <p className="text-base font-bold text-gray-900">{accountsWithOpps}</p>
          </div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-3 flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center shrink-0">
            <Brain className="w-4 h-4 text-indigo-600" />
          </div>
          <div>
            <p className="text-xs text-gray-500">Neue Vorschläge</p>
            <p className="text-base font-bold text-indigo-700">{totalNew}</p>
          </div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-3 flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-green-50 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-green-600" />
          </div>
          <div>
            <p className="text-xs text-gray-500">Interessant markiert</p>
            <p className="text-base font-bold text-green-700">{totalInteresting}</p>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="flex items-center gap-3">
        <input
          type="text"
          placeholder="Account suchen..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm flex-1 max-w-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <span className="text-sm text-gray-400">{filtered.length} Accounts</span>
      </div>

      {/* Account Grid */}
      {loading ? (
        <div className="py-16 text-center text-gray-400">Laden...</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((account) => {
            const stats = oppMap[account.id]
            const hasNew = stats?.newCount > 0
            const isGenerating = generating === account.id
            return (
              <div
                key={account.id}
                onClick={() => router.push(`/ai-opportunities/${account.id}`)}
                className="bg-white rounded-xl border border-gray-200 p-4 hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-gray-900 truncate group-hover:text-blue-700 transition-colors">
                        {account.companyName}
                      </p>
                      {hasNew && (
                        <span className="shrink-0 w-2 h-2 rounded-full bg-blue-500" title="Neue Vorschläge" />
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">{account.institutionType || '—'}</p>
                  </div>
                  <ChevronRight size={16} className="text-gray-300 group-hover:text-blue-400 transition-colors shrink-0 mt-1" />
                </div>

                <div className="mt-3 flex items-center gap-3">
                  {stats ? (
                    <>
                      <span className="text-xs text-gray-500">{stats.total} Vorschläge</span>
                      {stats.newCount > 0 && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-medium">
                          {stats.newCount} neu
                        </span>
                      )}
                      {stats.interesting > 0 && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-green-100 text-green-700 font-medium">
                          {stats.interesting} interessant
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-gray-400">Noch nicht analysiert</span>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between">
                  {stats?.lastAt ? (
                    <p className="text-[11px] text-gray-400">
                      Zuletzt: {new Date(stats.lastAt).toLocaleDateString('de-DE')}
                    </p>
                  ) : (
                    <span />
                  )}
                  <button
                    onClick={(e) => handleGenerate(e, account)}
                    disabled={isGenerating}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-60"
                  >
                    {isGenerating
                      ? <><RefreshCw size={11} className="animate-spin" /> Analysiere…</>
                      : <><Sparkles size={11} /> Analysieren</>
                    }
                  </button>
                </div>
              </div>
            )
          })}
          {filtered.length === 0 && (
            <div className="col-span-3 py-16 text-center text-gray-400">
              Keine Accounts gefunden
            </div>
          )}
        </div>
      )}
    </div>
  )
}
