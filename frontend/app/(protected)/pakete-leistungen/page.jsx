'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Package, Boxes, BookOpen, Plus, Trash2, Save, ShieldAlert } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '@/lib/api'
import { getUser } from '@/lib/auth'
import { refreshSprintSettings } from '@/lib/acquisitionSettings'
import { TEAM_ROLES } from '@/lib/acquisitionTeam'
import { ServiceCatalogTab } from '../settings/page'

const CLS_INPUT = 'w-full border border-gray-300 rounded-md px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500'
const CLS_LABEL = 'block text-xs font-medium text-gray-500 mb-1'

const TABS = [
  { id: 'leistungen', label: 'Leistungen', icon: BookOpen },
  { id: 'umfang', label: 'Umfang', icon: Package },
  { id: 'paket', label: 'Paket', icon: Boxes },
]

const DURATION_UNITS = [
  { value: 'day', label: 'Tag(e)' },
  { value: 'week', label: 'Woche(n)' },
  { value: 'month', label: 'Monat(e)' },
]

function slugify(value) {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }
  return String(value || '')
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => map[c] || c)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
}

let localSeq = 0
function nextId(prefix) {
  localSeq += 1
  return `${prefix}-${Date.now()}-${localSeq}`
}

export default function PackagesServicesPage() {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [activeTab, setActiveTab] = useState('leistungen')
  const [packages, setPackages] = useState([]) // Umfang-Vorlagen
  const [bundles, setBundles] = useState([]) // Pakete (Leistungen + Umfang)
  const [services, setServices] = useState([])
  const [serviceFilter, setServiceFilter] = useState('') // gewählte Dienstleistung
  const [selectedId, setSelectedId] = useState('')
  const [selectedBundleId, setSelectedBundleId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingBundle, setSavingBundle] = useState(false)

  // Nur für Administratoren
  useEffect(() => {
    if (getUser()?.role === 'admin') setAuthorized(true)
    else router.replace('/')
  }, [router])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [market, serviceRows] = await Promise.all([
        api.get('/acquisition-market'),
        api.get('/proposals/services').catch(() => []),
      ])

      const pkgList = (Array.isArray(market?.packages) ? market.packages : []).map((p) => ({
        _id: p.key,
        key: p.key,
        label: p.label || p.key,
        price: p.price != null ? String(p.price) : '',
        duration: p.duration != null ? String(p.duration) : '',
        durationUnit: p.durationUnit || 'day',
        serviceId: p.serviceId || p.service?.id || '',
        roles: (Array.isArray(p.roles) ? p.roles : []).map((r) => ({
          _id: nextId('role'),
          role: r.role || '',
          headcount: r.headcount || 1,
        })),
      }))
      setPackages(pkgList)
      setSelectedId((cur) => (pkgList.some((p) => p._id === cur) ? cur : pkgList[0]?._id || ''))

      const bundleList = (Array.isArray(market?.bundles) ? market.bundles : []).map((b) => ({
        _id: b.key,
        key: b.key,
        label: b.label || b.key,
        items: (Array.isArray(b.items) ? b.items : []).map((it) => ({
          _id: nextId('item'),
          serviceId: it.serviceId || it.service?.id || '',
          umfangKey: it.umfangKey || it.umfang?.key || '',
          quantity: it.quantity || 1,
        })),
      }))
      setBundles(bundleList)
      setSelectedBundleId((cur) => (bundleList.some((b) => b._id === cur) ? cur : bundleList[0]?._id || ''))

      setServices(Array.isArray(serviceRows) ? serviceRows : serviceRows?.services || [])
    } catch {
      toast.error('Konfiguration konnte nicht geladen werden')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (authorized) load()
  }, [authorized, load])

  // ─── Pakete ───
  function addPackage() {
    const p = { _id: nextId('pkg'), key: '', label: '', price: '', duration: '', durationUnit: 'day', serviceId: serviceFilter || '', roles: [] }
    setPackages((prev) => [...prev, p])
    setSelectedId(p._id)
  }

  function updatePackage(pkgId, patch) {
    setPackages((prev) => prev.map((p) => (p._id === pkgId ? { ...p, ...patch } : p)))
  }

  function removePackage(pkgId) {
    const next = packages.filter((p) => p._id !== pkgId)
    setPackages(next)
    if (selectedId === pkgId) setSelectedId(next[0]?._id || '')
  }

  // ─── Berater-Rollen eines Pakets ───
  function addRoleRow(pkgId) {
    setPackages((prev) =>
      prev.map((p) =>
        p._id === pkgId
          ? { ...p, roles: [...p.roles, { _id: nextId('role'), role: '', headcount: 1 }] }
          : p
      )
    )
  }

  function updateRoleRow(pkgId, rowId, patch) {
    setPackages((prev) =>
      prev.map((p) =>
        p._id === pkgId
          ? { ...p, roles: p.roles.map((r) => (r._id === rowId ? { ...r, ...patch } : r)) }
          : p
      )
    )
  }

  function removeRoleRow(pkgId, rowId) {
    setPackages((prev) =>
      prev.map((p) =>
        p._id === pkgId ? { ...p, roles: p.roles.filter((r) => r._id !== rowId) } : p
      )
    )
  }

  async function saveAll(e) {
    e?.preventDefault()
    setSaving(true)
    try {
      // Paket-Keys: bestehende übernehmen, neue aus der Bezeichnung ableiten (eindeutig)
      const usedKeys = new Set()
      const prepared = []
      for (const p of packages) {
        const label = (p.label || '').trim()
        if (!label) continue
        let key = (p.key || '').trim() || slugify(label) || 'paket'
        const base = key
        let n = 2
        while (usedKeys.has(key)) key = `${base}-${n++}`
        usedKeys.add(key)
        prepared.push({
          _id: p._id,
          key,
          label,
          price: p.price === '' || p.price == null ? null : Number(p.price),
          duration: p.duration === '' || p.duration == null ? null : Number(p.duration),
          durationUnit: p.durationUnit || 'day',
          serviceId: p.serviceId || null,
          roles: (p.roles || [])
            .filter((r) => r.role)
            .map((r) => ({ role: r.role, headcount: Math.max(1, Number(r.headcount) || 1) })),
        })
      }
      if (!prepared.length) {
        toast.error('Mindestens einen Umfang mit Bezeichnung anlegen')
        return
      }
      // Auswahl nach dem Speichern auf dasselbe Objekt (jetzt mit finalem Key) halten
      const currentKey = prepared.find((p) => p._id === selected?._id)?.key

      // Pakete inkl. Leistungen (zentrale Quelle)
      await api.put('/acquisition-market/packages', {
        packages: prepared.map((p) => ({
          key: p.key, label: p.label, price: p.price, duration: p.duration, durationUnit: p.durationUnit, serviceId: p.serviceId, roles: p.roles,
        })),
      })
      // Preise zusätzlich in den Einstellungen spiegeln (Angebots-Wizard)
      await api.put('/acquisition-settings', {
        packages: prepared.map((p) => ({ key: p.key, label: p.label, price: p.price })),
      })

      refreshSprintSettings().catch(() => {})
      toast.success('Umfang gespeichert')
      await load()
      if (currentKey) setSelectedId(currentKey)
    } catch (err) {
      toast.error(err.message || 'Fehler beim Speichern')
    } finally {
      setSaving(false)
    }
  }

  // ─── Pakete (Leistungen + gewählter Umfang) ───
  function addBundle() {
    const b = { _id: nextId('bundle'), key: '', label: '', items: [] }
    setBundles((prev) => [...prev, b])
    setSelectedBundleId(b._id)
  }

  function updateBundle(bundleId, patch) {
    setBundles((prev) => prev.map((b) => (b._id === bundleId ? { ...b, ...patch } : b)))
  }

  function removeBundle(bundleId) {
    const next = bundles.filter((b) => b._id !== bundleId)
    setBundles(next)
    if (selectedBundleId === bundleId) setSelectedBundleId(next[0]?._id || '')
  }

  function addBundleItem(bundleId) {
    setBundles((prev) =>
      prev.map((b) =>
        b._id === bundleId
          ? { ...b, items: [...b.items, { _id: nextId('item'), serviceId: '', umfangKey: '', quantity: 1 }] }
          : b
      )
    )
  }

  function updateBundleItem(bundleId, rowId, patch) {
    setBundles((prev) =>
      prev.map((b) =>
        b._id === bundleId
          ? { ...b, items: b.items.map((it) => (it._id === rowId ? { ...it, ...patch } : it)) }
          : b
      )
    )
  }

  function removeBundleItem(bundleId, rowId) {
    setBundles((prev) =>
      prev.map((b) =>
        b._id === bundleId ? { ...b, items: b.items.filter((it) => it._id !== rowId) } : b
      )
    )
  }

  async function saveBundles(e) {
    e?.preventDefault()
    setSavingBundle(true)
    try {
      const usedKeys = new Set()
      const prepared = []
      for (const b of bundles) {
        const label = (b.label || '').trim()
        if (!label) continue
        let key = (b.key || '').trim() || slugify(label) || 'paket'
        const base = key
        let n = 2
        while (usedKeys.has(key)) key = `${base}-${n++}`
        usedKeys.add(key)
        prepared.push({
          _id: b._id,
          key,
          label,
          items: (b.items || [])
            .filter((it) => it.serviceId && it.umfangKey)
            .map((it) => ({
              serviceId: it.serviceId,
              umfangKey: it.umfangKey,
              quantity: Math.max(1, Number(it.quantity) || 1),
            })),
        })
      }
      if (!prepared.length) {
        toast.error('Mindestens ein Paket mit Bezeichnung anlegen')
        return
      }
      const currentKey = prepared.find((b) => b._id === selectedBundle?._id)?.key
      await api.put('/acquisition-market/bundles', {
        bundles: prepared.map((b) => ({ key: b.key, label: b.label, items: b.items })),
      })
      toast.success('Pakete gespeichert')
      await load()
      if (currentKey) setSelectedBundleId(currentKey)
    } catch (err) {
      toast.error(err.message || 'Fehler beim Speichern')
    } finally {
      setSavingBundle(false)
    }
  }

  if (!authorized) return null

  const visiblePackages = serviceFilter ? packages.filter((p) => p.serviceId === serviceFilter) : packages
  const selected = visiblePackages.find((p) => p._id === selectedId) || visiblePackages[0] || null
  const selectedBundle = bundles.find((b) => b._id === selectedBundleId) || bundles[0] || null

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-4 group-data-[collapsed=true]/sidebar:max-w-none">
      <div className="mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Pakete &amp; Leistungen</h1>
        <p className="text-sm text-gray-500 mt-1">
          Dienstkatalog, Umfang-Vorlagen und Pakete (Leistungen mit Umfang) verwalten
        </p>
      </div>

      <div className="flex flex-wrap gap-1 bg-gray-100 rounded-lg p-1 w-fit">
        {TABS.map((tab) => {
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${
                activeTab === tab.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          )
        })}
      </div>

      {activeTab === 'leistungen' && <ServiceCatalogTab />}

      {activeTab === 'umfang' && (
        <>
          {loading ? (
            <div className="flex justify-center py-16">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
              {/* Paket-Auswahl */}
              <div className="bg-white rounded-xl border border-gray-200 p-2 space-y-2">
                <div className="px-1 pt-1">
                  <label className={CLS_LABEL}>Dienstleistung</label>
                  <select
                    value={serviceFilter}
                    onChange={(e) => setServiceFilter(e.target.value)}
                    className={CLS_INPUT}
                  >
                    <option value="">— Alle Dienstleistungen —</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-gray-400 mt-1">
                    Wähle eine Dienstleistung, um ihre Umfänge zu pflegen.
                  </p>
                </div>
                <div className="space-y-1">
                {visiblePackages.map((p) => {
                  const count = (p.roles || []).length
                  const active = selected?._id === p._id
                  return (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setSelectedId(p._id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm text-left transition-colors ${
                        active ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Package className="w-4 h-4 shrink-0" />
                        <span className="truncate">{p.label || 'Unbenannter Umfang'}</span>
                      </span>
                      <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-xs ${active ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                        {count}
                      </span>
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={addPackage}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 mt-1 rounded-lg text-sm font-medium text-blue-700 border border-dashed border-blue-200 hover:bg-blue-50"
                >
                  <Plus className="w-4 h-4" /> Neuer Umfang
                </button>
                </div>
              </div>

              {/* Formular für das gewählte Paket */}
              {!selected ? (
                <div className="lg:col-span-3 bg-white rounded-xl border border-dashed border-gray-300 py-16 text-center">
                  <Package className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                  <p className="text-sm text-gray-500">Noch keine Umfänge – lege den ersten an.</p>
                </div>
              ) : (
                <form onSubmit={saveAll} className="lg:col-span-3 bg-white rounded-xl border border-gray-200 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-gray-900">
                        Umfang „{selected.label || 'Unbenannt'}“
                      </h2>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Bezeichnung, Preis, Dauer und enthaltene Berater-Rollen (mit Umfang).
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => removePackage(selected._id)}
                        className="p-1.5 rounded hover:bg-red-50 text-red-600"
                        title="Umfang entfernen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className={CLS_LABEL}>Dienstleistung</label>
                    <select
                      value={selected.serviceId || ''}
                      onChange={(e) => updatePackage(selected._id, { serviceId: e.target.value })}
                      className={CLS_INPUT}
                    >
                      <option value="">-- Dienstleistung wählen --</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={CLS_LABEL}>Bezeichnung</label>
                      <input
                        value={selected.label}
                        onChange={(e) => updatePackage(selected._id, { label: e.target.value })}
                        className={CLS_INPUT}
                        placeholder="z. B. Premium"
                      />
                    </div>
                    <div>
                      <label className={CLS_LABEL}>Preis (€)</label>
                      <input
                        type="number" min="0" step="0.01"
                        value={selected.price}
                        onChange={(e) => updatePackage(selected._id, { price: e.target.value })}
                        className={CLS_INPUT}
                        placeholder="z.B. 9990"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={CLS_LABEL}>Dauer</label>
                      <input
                        type="number" min="1" step="1"
                        value={selected.duration}
                        onChange={(e) => updatePackage(selected._id, { duration: e.target.value })}
                        className={CLS_INPUT}
                        placeholder="z.B. 2"
                      />
                    </div>
                    <div>
                      <label className={CLS_LABEL}>Einheit</label>
                      <select
                        value={selected.durationUnit || 'day'}
                        onChange={(e) => updatePackage(selected._id, { durationUnit: e.target.value })}
                        className={CLS_INPUT}
                      >
                        {DURATION_UNITS.map((u) => (
                          <option key={u.value} value={u.value}>{u.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Berater-Rollen */}
                  <div className="pt-3 border-t border-gray-100">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Berater-Rollen</p>
                        <p className="text-xs text-gray-500">Welche Berater-Rollen dieser Umfang enthält – je mit Umfang (Personen).</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => addRoleRow(selected._id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
                        title="Rolle hinzufügen"
                      >
                        <Plus className="w-4 h-4" /> Rolle hinzufügen
                      </button>
                    </div>

                    {selected.roles.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-gray-200 py-8 text-center text-sm text-gray-400">
                        Noch keine Rollen – füge die erste hinzu.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-[1fr_110px_40px] gap-2 px-1 text-xs font-medium text-gray-500">
                          <span>Berater-Rolle</span>
                          <span className="text-center">Umfang</span>
                          <span />
                        </div>
                        {selected.roles.map((r) => (
                          <div key={r._id} className="grid grid-cols-[1fr_110px_40px] gap-2 items-center">
                            <select
                              value={r.role}
                              onChange={(e) => updateRoleRow(selected._id, r._id, { role: e.target.value })}
                              className={CLS_INPUT}
                            >
                              <option value="">-- Rolle wählen --</option>
                              {TEAM_ROLES.map((role) => (
                                <option key={role.key} value={role.key}>{role.label}</option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min="1"
                              value={r.headcount}
                              onChange={(e) => updateRoleRow(selected._id, r._id, { headcount: e.target.value })}
                              className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm text-center text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                              title="Umfang (Anzahl Personen)"
                            />
                            <button
                              type="button"
                              onClick={() => removeRoleRow(selected._id, r._id)}
                              className="p-1.5 rounded hover:bg-red-50 text-red-600 justify-self-end"
                              title="Rolle entfernen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                    <p className="text-xs text-gray-400 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5" /> Umfang-Vorlagen werden in Paketen verwendet.
                    </p>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" /> {saving ? 'Speichern...' : 'Speichern'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'paket' && (
        <>
          {loading ? (
            <div className="flex justify-center py-16">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
              {/* Paket-Auswahl */}
              <div className="bg-white rounded-xl border border-gray-200 p-2 space-y-2">
                <div className="px-1 pt-1">
                  <label className={CLS_LABEL}>Pakete</label>
                  <p className="text-[11px] text-gray-400">
                    Ein Paket bündelt mehrere Leistungen – je mit gewähltem Umfang.
                  </p>
                </div>
                <div className="space-y-1">
                  {bundles.map((b) => {
                    const count = (b.items || []).length
                    const active = selectedBundle?._id === b._id
                    return (
                      <button
                        key={b._id}
                        type="button"
                        onClick={() => setSelectedBundleId(b._id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm text-left transition-colors ${
                          active ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Boxes className="w-4 h-4 shrink-0" />
                          <span className="truncate">{b.label || 'Unbenanntes Paket'}</span>
                        </span>
                        <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-xs ${active ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                          {count}
                        </span>
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    onClick={addBundle}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 mt-1 rounded-lg text-sm font-medium text-blue-700 border border-dashed border-blue-200 hover:bg-blue-50"
                  >
                    <Plus className="w-4 h-4" /> Neues Paket
                  </button>
                </div>
              </div>

              {/* Formular für das gewählte Paket */}
              {!selectedBundle ? (
                <div className="lg:col-span-3 bg-white rounded-xl border border-dashed border-gray-300 py-16 text-center">
                  <Boxes className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                  <p className="text-sm text-gray-500">Noch keine Pakete – lege das erste an.</p>
                </div>
              ) : (
                <form onSubmit={saveBundles} className="lg:col-span-3 bg-white rounded-xl border border-gray-200 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-gray-900">
                        Paket „{selectedBundle.label || 'Unbenannt'}“
                      </h2>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Bezeichnung und enthaltene Leistungen (mit Umfang).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeBundle(selectedBundle._id)}
                      className="p-1.5 rounded hover:bg-red-50 text-red-600"
                      title="Paket entfernen"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <label className={CLS_LABEL}>Bezeichnung</label>
                    <input
                      value={selectedBundle.label}
                      onChange={(e) => updateBundle(selectedBundle._id, { label: e.target.value })}
                      className={CLS_INPUT}
                      placeholder="z. B. Digitalisierung Komplett"
                    />
                  </div>

                  {/* Leistungen mit Umfang */}
                  <div className="pt-3 border-t border-gray-100">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Leistungen</p>
                        <p className="text-xs text-gray-500">Verschiedene Leistungen – je mit gewähltem Umfang.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => addBundleItem(selectedBundle._id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
                        title="Leistung hinzufügen"
                      >
                        <Plus className="w-4 h-4" /> Leistung hinzufügen
                      </button>
                    </div>

                    {services.length === 0 && (
                      <p className="mb-3 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-md px-3 py-2">
                        Keine Leistung im Katalog – lege zuerst im Tab „Leistungen“ Leistungen an.
                      </p>
                    )}

                    {selectedBundle.items.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-gray-200 py-8 text-center text-sm text-gray-400">
                        Noch keine Leistungen – füge die erste hinzu.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-[1fr_1fr_90px_40px] gap-2 px-1 text-xs font-medium text-gray-500">
                          <span>Leistung</span>
                          <span>Umfang</span>
                          <span className="text-center">Menge</span>
                          <span />
                        </div>
                        {selectedBundle.items.map((it) => (
                          <div key={it._id} className="grid grid-cols-[1fr_1fr_90px_40px] gap-2 items-center">
                            <select
                              value={it.serviceId}
                              onChange={(e) => updateBundleItem(selectedBundle._id, it._id, { serviceId: e.target.value })}
                              className={CLS_INPUT}
                            >
                              <option value="">-- Leistung wählen --</option>
                              {services.map((svc) => (
                                <option key={svc.id} value={svc.id}>{svc.name}</option>
                              ))}
                            </select>
                            <select
                              value={it.umfangKey}
                              onChange={(e) => updateBundleItem(selectedBundle._id, it._id, { umfangKey: e.target.value })}
                              className={CLS_INPUT}
                            >
                              <option value="">-- Umfang wählen --</option>
                              {packages.map((p) => (
                                <option key={p.key} value={p.key}>{p.label}</option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) => updateBundleItem(selectedBundle._id, it._id, { quantity: e.target.value })}
                              className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm text-center text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                              title="Menge"
                            />
                            <button
                              type="button"
                              onClick={() => removeBundleItem(selectedBundle._id, it._id)}
                              className="p-1.5 rounded hover:bg-red-50 text-red-600 justify-self-end"
                              title="Leistung entfernen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                    <p className="text-xs text-gray-400 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5" /> Pakete sind dienstleistungsübergreifend.
                    </p>
                    <button
                      type="submit"
                      disabled={savingBundle}
                      className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" /> {savingBundle ? 'Speichern...' : 'Speichern'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
