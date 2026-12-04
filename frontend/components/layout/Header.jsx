'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  Bell, Search, X, CheckCheck, Clock, Zap, Calendar, DollarSign,
  AlertCircle, Info, CheckCircle, XCircle, CalendarClock, FileText, Crosshair
} from 'lucide-react'
import { getUser as getAuthUser } from '@/lib/auth'
import { getInitials } from '@/lib/utils'
import { api } from '@/lib/api'
import { getPipelines } from '@/lib/pipeline'
import { stepBySlugAnywhere } from '@/lib/pipelineLogic'

const PAGE_TITLES = {
  '/': 'Dashboard',
  '/accounts': 'Accounts',
  '/contacts': 'Kontakte',
  '/pipeline': 'Deals',
  '/proposals': 'Angebote',
  '/projects': 'Projekte',
  '/team': 'Team',
  '/activities': 'Aktivitäten',
  '/tasks': 'Aufgaben',
  '/documents': 'Dokumente',
  '/segments': 'Segmente',
  '/key-accounts': 'Key Account Management',
  '/cross-selling': 'Cross-Selling',
  '/ai-opportunities': 'KI-Opportunities',
  '/news': 'News-Monitoring',
  '/skills': 'Skills',
  '/timesheets': 'Zeiterfassung',
  '/leave': 'Abwesenheiten',
  '/expenses': 'Reisekosten',
  '/invoices': 'Rechnungen',
  '/incoming-invoices': 'Eingangsrechnungen',
  '/workflows': 'Workflow-Automatisierung',
  '/admin': 'Administration',
  '/settings': 'Einstellungen',
  '/crm-profil': 'CRM-Profil',
  '/pakete-leistungen': 'Pakete & Leistungen',
  '/mein-bereich': 'Mein Bereich',
}

const AKQUISE_TITLES = {
  '/akquise':           'Zielkunden',
  '/akquise/dashboard': 'Akquise-Übersicht',
  '/akquise/me':        'Mein Bereich',
  '/akquise/tasks':     'Aufgaben',
  '/akquise/documents': 'Dokumente',
  '/akquise/import':    'Listen-Import',
  '/akquise/blocklist': 'Sperrliste',
  '/akquise/activities':'Aktivitäten',
  '/akquise/offers':    'Angebote',
  '/akquise/outreach':  'Outreach',
  '/akquise/contacts':  'Kontakte',
  '/akquise/reporting': 'Reporting',
  '/akquise/market':    'Marktauswahl',
  '/akquise/bafa':      'Förderungen',
  '/akquise/workflows': 'Akquise-Workflows',
  '/akquise/settings':  'Akquise-Einstellungen',
}

function getPageTitle(pathname) {
  if (pathname === '/workflows/new') return 'Neuer Workflow'
  if (/^\/workflows\/[^/]+\/edit$/.test(pathname)) return 'Workflow bearbeiten'
  if (AKQUISE_TITLES[pathname]) return AKQUISE_TITLES[pathname]
  if (/^\/akquise\/offers\/new$/.test(pathname)) return 'Neues Angebot'
  if (/^\/akquise\/offers\/[^/]+$/.test(pathname)) return 'Angebot'
  if (/^\/akquise\/[^/]+\/handover$/.test(pathname)) return 'Übergabe'
  if (/^\/akquise\/[^/]+\/assessment$/.test(pathname)) return 'KI-Assessment'
  if (/^\/akquise\/[^/]+\/proposals$/.test(pathname)) return 'Projektvorschläge'
  if (/^\/akquise\/[^/]+\/edit$/.test(pathname)) return 'Zielkunde bearbeiten'
  const stepMatch = pathname.match(/^\/akquise\/[^/]+\/prozess\/([^/]+)$/)
  if (stepMatch) {
    const step = stepBySlugAnywhere(stepMatch[1], getPipelines())
    return step?.label || 'Akquise-Schritt'
  }
  if (/^\/akquise\/[^/]+\/prozess$/.test(pathname)) return 'Akquise-Prozess'
  if (pathname.startsWith('/akquise/')) return 'Zielkunde'
  if (/^\/ai-opportunities\/[^/]+$/.test(pathname)) return 'KI-Opportunities'
  if (/^\/key-accounts\/[^/]+$/.test(pathname)) return 'Key Account'
  if (/^\/accounts\/[^/]+$/.test(pathname)) return 'Account'
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname]
  const base = '/' + pathname.split('/').filter(Boolean)[0]
  return PAGE_TITLES[base] || 'CRM'
}

// Bereichs-Label für die Breadcrumb-Zeile in der Topbar (wie im Mockup).
function getBreadcrumb(pathname, title) {
  if (pathname === '/') return ['Portal', 'Dashboard']
  const seg = '/' + pathname.split('/').filter(Boolean)[0]
  let group = null
  if (seg === '/akquise') group = 'Akquise'
  else if (seg === '/admin' || seg === '/crm-profil' || seg === '/pakete-leistungen') group = 'Admin'
  else if (seg === '/settings') group = 'System'
  else if (seg === '/mein-bereich') group = 'Portal'
  else if (['/accounts', '/contacts', '/activities', '/pipeline', '/proposals', '/contracts'].includes(seg)) group = 'Kunden & Vertrieb'
  else if (['/projects', '/team', '/tasks', '/documents', '/timesheets'].includes(seg)) group = 'Mandate'
  if (!group || group === title) return [title]
  return [group, title]
}

// Notification type → icon / color
const NOTIF_CONFIG = {
  workflow_success:    { icon: Zap,          color: 'text-violet-600', bg: 'bg-violet-50' },
  workflow_failed:     { icon: AlertCircle,  color: 'text-red-600',    bg: 'bg-red-50'    },
  timesheet_approved:  { icon: CheckCircle,  color: 'text-green-600',  bg: 'bg-green-50'  },
  timesheet_returned:  { icon: Clock,        color: 'text-amber-600',  bg: 'bg-amber-50'  },
  leave_approved:      { icon: CheckCircle,  color: 'text-green-600',  bg: 'bg-green-50'  },
  leave_rejected:      { icon: XCircle,      color: 'text-red-600',    bg: 'bg-red-50'    },
  expense_approved:    { icon: CheckCircle,  color: 'text-green-600',  bg: 'bg-green-50'  },
  expense_rejected:    { icon: XCircle,      color: 'text-red-600',    bg: 'bg-red-50'    },
  expense_paid:        { icon: DollarSign,   color: 'text-blue-600',   bg: 'bg-blue-50'   },
  // Akquise-Fälligkeiten (aus /acquisition/me/summary, nur im Client erzeugt)
  sprint_followup:     { icon: CalendarClock, color: 'text-amber-600', bg: 'bg-amber-50'  },
  sprint_offer:        { icon: FileText,     color: 'text-blue-600',    bg: 'bg-blue-50'   },
}

function timeAgo(date) {
  const diff = Date.now() - new Date(date)
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'gerade eben'
  if (m < 60) return `vor ${m} Min.`
  const h = Math.floor(m / 60)
  if (h < 24) return `vor ${h} Std.`
  return `vor ${Math.floor(h / 24)} d.`
}

export default function Header() {
  const pathname = usePathname()
  const router = useRouter()
  const user = getAuthUser()
  const [dynamicTitle, setDynamicTitle] = useState(null)
  const title = dynamicTitle || getPageTitle(pathname)
  const crumbs = getBreadcrumb(pathname, title)

  // Dynamischer Seitentitel (gesetzt von Detailseiten via Custom Event)
  useEffect(() => {
    setDynamicTitle(null)
    const handler = () => setDynamicTitle(window.__pageTitle || null)
    window.addEventListener('page-title-changed', handler)
    return () => window.removeEventListener('page-title-changed', handler)
  }, [pathname])

  const [notifications, setNotifications] = useState([])
  const [sprintReminders, setSprintReminders] = useState([])
  const [open, setOpen] = useState(false)
  const dropdownRef = useRef(null)

  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const searchRef = useRef(null)

  const allNotifications = useMemo(
    () => [...sprintReminders, ...notifications],
    [sprintReminders, notifications]
  )
  const unreadCount = allNotifications.filter(n => !n.read).length

  const loadNotifications = useCallback(async () => {
    try {
      const data = await api.get('/notifications')
      if (data) setNotifications(data)
    } catch {}
  }, [])

  // Sprint-Fälligkeiten (überfällige/heutige nächste Schritte, bald ablaufende Angebote)
  const loadSprintReminders = useCallback(async () => {
    try {
      const data = await api.get('/acquisition/me/summary')
      const items = []
      const add = (t, kind) => items.push({
        id: `sprint-${kind}-${t.id}`,
        type: 'sprint_followup',
        read: false,
        title: kind === 'overdue' ? 'Überfälliger nächster Schritt' : 'Heute fällig',
        message: `${t.companyName}: ${t.nextStep || 'Nächster Schritt'}`,
        link: `/akquise/${t.id}`,
        createdAt: t.nextStepDue,
      })
      for (const t of data?.followUps?.overdue || []) add(t, 'overdue')
      for (const t of data?.followUps?.dueToday || []) add(t, 'today')
      const soon = Date.now() + 7 * 86400000
      for (const o of data?.offers || []) {
        if (o.validUntil && new Date(o.validUntil) <= soon) {
          items.push({
            id: `sprint-offer-${o.id}`,
            type: 'sprint_offer',
            read: false,
            title: 'Angebot läuft bald ab',
            message: `${o.offerNumber} · ${o.acquisitionTarget?.companyName || 'Zielkunde'}`,
            link: `/akquise/offers/${o.id}`,
            createdAt: o.validUntil,
          })
        }
      }
      setSprintReminders(items)
    } catch {}
  }, [])

  // Initial load + poll every 30s
  useEffect(() => {
    loadNotifications()
    loadSprintReminders()
    const interval = setInterval(loadNotifications, 30000)
    const sprintInterval = setInterval(loadSprintReminders, 60000)
    return () => {
      clearInterval(interval)
      clearInterval(sprintInterval)
    }
  }, [loadNotifications, loadSprintReminders])

  // Globale Suche: Sprint-Zielkunden
  useEffect(() => {
    const q = search.trim()
    if (q.length < 2) { setSearchResults([]); return }
    const timer = setTimeout(async () => {
      setSearchLoading(true)
      try {
        const data = await api.get(`/acquisition?q=${encodeURIComponent(q)}`)
        const list = Array.isArray(data) ? data : data?.data || []
        setSearchResults(list.slice(0, 6))
      } catch {
        setSearchResults([])
      } finally {
        setSearchLoading(false)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  // Close dropdown/search on outside click
  useEffect(() => {
    function handleOutsideClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false)
      }
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  function clearSearch() {
    setSearch('')
    setSearchOpen(false)
    setSearchResults([])
  }

  async function markRead(id) {
    try {
      await api.put(`/notifications/${id}/read`, {})
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n))
    } catch {}
  }

  async function markAllRead() {
    // Sprint-Erinnerungen sind rein clientseitig → nur lokal ausblenden
    setSprintReminders([])
    try {
      await api.put('/notifications/read-all', {})
      setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    } catch {}
  }

  async function deleteNotif(id, e) {
    e.stopPropagation()
    if (String(id).startsWith('sprint-')) {
      setSprintReminders(prev => prev.filter(n => n.id !== id))
      return
    }
    try {
      await api.delete(`/notifications/${id}`)
      setNotifications(prev => prev.filter(n => n.id !== id))
    } catch {}
  }

  function handleNotifClick(n) {
    if (!n.read) {
      if (String(n.id).startsWith('sprint-')) {
        setSprintReminders(prev => prev.filter(x => x.id !== n.id))
      } else {
        markRead(n.id)
      }
    }
    if (n.link) {
      router.push(n.link)
      setOpen(false)
    }
  }

  return (
    <header className="h-[62px] bg-white border-b border-gray-200 flex items-center px-6 justify-between gap-4 shrink-0 z-50">
      {/* Left: Breadcrumb + Page title */}
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[11.5px] leading-none text-gray-400 mb-1 flex-wrap">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-gray-300">/</span>}
              <span className={i === crumbs.length - 1 ? 'text-gray-700 font-semibold' : ''}>{c}</span>
            </span>
          ))}
        </div>
        <h1 className="text-base font-extrabold tracking-tight text-gray-900 leading-tight truncate">{title}</h1>
      </div>

      {/* Right: Search + Notifications + User */}
      <div className="flex items-center gap-3">
        {/* Search bar */}
        <div ref={searchRef} className="relative hidden sm:block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setSearchOpen(true) }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchResults[0]) {
                router.push(`/akquise/${searchResults[0].id}`)
                clearSearch()
              } else if (e.key === 'Escape') {
                clearSearch()
              }
            }}
            placeholder="Zielkunden suchen..."
            className="pl-9 pr-4 py-1.5 text-sm bg-gray-100 border border-transparent rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white focus:border-transparent w-52 transition-all"
          />
          {searchOpen && search.trim().length >= 2 && (
            <div className="absolute right-0 top-full mt-2 w-80 bg-white border border-gray-200 rounded-xl shadow-xl z-[9999] overflow-hidden">
              {searchLoading ? (
                <p className="px-4 py-3 text-xs text-gray-400">Suche…</p>
              ) : searchResults.length === 0 ? (
                <p className="px-4 py-3 text-xs text-gray-400">Keine Zielkunden gefunden</p>
              ) : (
                searchResults.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      router.push(`/akquise/${t.id}`)
                      clearSearch()
                    }}
                    className="flex items-center gap-2 w-full px-4 py-2.5 text-left hover:bg-gray-50 border-b border-gray-50 last:border-0"
                  >
                    <Crosshair className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-gray-900 truncate">{t.companyName}</span>
                      <span className="block text-[11px] text-gray-400 truncate">{t.segment} · {t.status}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Notifications */}
        <div ref={dropdownRef} className="relative">
          <button
            onClick={() => setOpen(o => !o)}
            className="relative flex items-center justify-center w-9 h-9 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-0.5 bg-red-500 rounded-full text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {open && (
            <div className="absolute right-0 top-full mt-2 w-80 bg-white border border-gray-200 rounded-2xl shadow-xl z-[9999] overflow-visible">
              {/* Dropdown header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm text-gray-900">Benachrichtigungen</span>
                  {unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-full font-medium">
                      {unreadCount} neu
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    onClick={markAllRead}
                    className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
                  >
                    <CheckCheck className="w-3 h-3" /> Alle lesen
                  </button>
                )}
              </div>

              {/* Notification list */}
              <div className="max-h-96 overflow-y-auto divide-y divide-gray-50">
                {allNotifications.length === 0 ? (
                  <div className="py-12 text-center">
                    <Bell className="w-8 h-8 text-gray-200 mx-auto mb-2" />
                    <p className="text-sm text-gray-400">Keine Benachrichtigungen</p>
                  </div>
                ) : (
                  allNotifications.map(n => {
                    const cfg = NOTIF_CONFIG[n.type] || { icon: Info, color: 'text-gray-500', bg: 'bg-gray-50' }
                    const Icon = cfg.icon
                    return (
                      <div
                        key={n.id}
                        onClick={() => handleNotifClick(n)}
                        className={`flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50 transition-colors
                          ${!n.read ? 'bg-blue-50/40' : ''}`}
                      >
                        <div className={`p-1.5 rounded-xl ${cfg.bg} shrink-0 mt-0.5`}>
                          <Icon className={`w-3.5 h-3.5 ${cfg.color}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-1">
                            <p className={`text-xs font-semibold leading-tight ${n.read ? 'text-gray-600' : 'text-gray-900'}`}>
                              {n.title}
                            </p>
                            <button
                              onClick={(e) => deleteNotif(n.id, e)}
                              className="shrink-0 text-gray-300 hover:text-gray-500 ml-1 mt-0.5"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{n.message}</p>
                          <p className="text-[10px] text-gray-400 mt-1">{timeAgo(n.createdAt)}</p>
                        </div>
                        {!n.read && (
                          <div className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0 mt-2" />
                        )}
                      </div>
                    )
                  })
                )}
              </div>

              {/* Footer */}
              {allNotifications.length > 0 && (
                <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50">
                  <p className="text-xs text-gray-400 text-center">
                    {allNotifications.length} Benachrichtigung{allNotifications.length !== 1 ? 'en' : ''}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* User avatar */}
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-600 text-white text-xs font-bold cursor-pointer hover:bg-blue-700 transition-colors">
            {getInitials(user?.name || user?.email || 'U')}
          </div>
          <span className="hidden md:block text-sm font-medium text-gray-700">
            {user?.name || 'Benutzer'}
          </span>
        </div>
      </div>
    </header>
  )
}
