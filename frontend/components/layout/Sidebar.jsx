'use client'

import { useEffect, useState, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  LayoutDashboard,
  Gauge,
  Building2,
  Users,
  TrendingUp,
  FileText,
  Briefcase,
  Activity,
  CheckSquare,
  FolderOpen,
  LogOut,
  Settings,
  FileCheck,
  Star,
  Brain,
  Newspaper,
  GraduationCap,
  Clock,
  CalendarOff,
  Receipt,
  FileSpreadsheet,
  ArrowDownToLine,
  ShoppingCart,
  Package,
  UserCog,
  Zap,
  Calculator,
  Banknote,
  Crosshair,
  ShieldCheck,
  Upload,
  ShieldAlert,
  Send,
  BarChart3,
  MapPin,
  GitBranch,
  LayoutGrid,
  Link2,
  Tag,
  Bell,
  BookOpen,
  AlertTriangle,
  Megaphone,
} from 'lucide-react'
import { getUser, logout } from '@/lib/auth'
import { usePermissions } from '@/lib/permissions'
import { isPathHidden, CRM_PROFILE_EVENT } from '@/lib/crmProfile'
import PonturoLogo from './PonturoLogo'

// ─── Feature-Gates ────────────────────────────────────────────────────────────
const FEATURE_GATES = {
  '/accounts':          'accounts',
  '/contacts':          'contacts',
  '/activities':        'activities',
  '/documents':         'documents',
  '/pipeline':          'pipeline',
  '/proposals':         'proposals',
  '/contracts':         'contracts',
  '/projects':          'projects',
  '/team':              'projects',
  '/tasks':             'tasks',
  '/timesheets':        'timesheets',
  '/key-accounts':      'key_accounts',
  '/ai-opportunities':  'ai_opportunities',
  '/news':              'news_monitoring',
  '/skills':            'skills',
  '/expenses':          'expenses',
  '/material-costs':    'material_costs',
  '/invoices':          'invoices',
  '/incoming-invoices': 'incoming_invoices',
  '/buchhaltung':       'buchhaltung',
  '/finanzplanung':     'finanzplanung',
  '/lohnverwaltung':    'lohnverwaltung',
  '/leave':             'leave',
  '/workflows':         'workflows',
  '/akquise':              'acquisition_targets',
  '/akquise/dashboard':    'acquisition_dashboard',
  '/akquise/import':       'acquisition_import',
  '/akquise/blocklist':    'acquisition_blocklist',
  '/akquise/activities':   'acquisition_activities',
  '/akquise/offers':       'acquisition_offers',
  '/akquise/outreach':     'acquisition_outreach',
  '/akquise/reporting':    'acquisition_reporting',
  '/akquise/market':       'acquisition_market',
  '/akquise/bafa':         'acquisition_bafa',
  '/akquise/contacts':     'acquisition_contacts',
  '/akquise/settings':     'acquisition_settings',
}

const FEATURE_ALT_GATES = {
  '/activities': 'acquisition_activities',
  '/tasks':      'acquisition_targets',
  '/documents':  'acquisition_targets',
  '/contacts':   'acquisition_contacts',
  '/proposals':  'acquisition_offers',
}

function legacyAcquisitionKey(key) {
  if (!key) return null
  return key.startsWith('acquisition_') ? key.replace(/^acquisition_/, 'sprint_') : null
}

const ROLE_LABELS = {
  admin: 'Administrator',
  consultant: 'Berater',
}

function featureKeyFor(href) {
  if (FEATURE_GATES[href]) return FEATURE_GATES[href]
  if (href.startsWith('/akquise')) return 'acquisition_targets'
  return null
}

// ─── Pinned Items (immer sichtbar, kein Flyout) ───────────────────────────────
const PINNED_ITEMS = [
  { label: 'Dashboard',    href: '/',             icon: LayoutDashboard },
  { label: 'Mein Bereich', href: '/mein-bereich', icon: Gauge },
]

// ─── Navigations-Gruppen (je Gruppe ein Icon → Flyout) ───────────────────────
const NAV_GROUPS = [
  {
    label: 'Akquise',
    icon: Crosshair,
    items: [
      { label: 'Akquise Dashboard',  href: '/akquise/dashboard',  icon: LayoutDashboard, acquisitionOnly: true },
      { label: 'Mein Bereich',       href: '/mein-bereich?view=akquise', icon: Gauge, acquisitionOnly: true },
      { label: 'Zielkunden',         href: '/akquise',            icon: Crosshair },
      { label: 'Outreach',           href: '/akquise/outreach',   icon: Send },
      { label: 'Förderungen',        href: '/akquise/bafa',       icon: Banknote },
      { label: 'Listen-Import',      href: '/akquise/import',     icon: Upload },
      { label: 'Sperrliste',         href: '/akquise/blocklist',  icon: ShieldAlert },
      { label: 'Marktauswahl',       href: '/akquise/market',     icon: MapPin },
      { label: 'Reporting',          href: '/akquise/reporting',  icon: BarChart3 },
      { label: 'Akquise-Workflows',  href: '/akquise/workflows',  icon: GitBranch, adminOnly: true },
    ],
  },
  {
    label: 'Kunden & Vertrieb',
    icon: Building2,
    items: [
      { label: 'Accounts',    href: '/accounts',  icon: Building2 },
      { label: 'Kontakte',    href: '/contacts',  icon: Users },
      { label: 'Aktivitäten', href: '/activities',icon: Activity },
      { label: 'Deals',       href: '/pipeline',  icon: TrendingUp },
      { label: 'Angebote',     href: '/proposals',    icon: FileText },
      { label: 'Verträge',     href: '/contracts',    icon: FileCheck },
      { label: 'Key Accounts', href: '/key-accounts', icon: Star },
    ],
  },
  {
    label: 'Mandate',
    icon: Briefcase,
    items: [
      { label: 'Projekte',      href: '/projects',   icon: Briefcase },
      { label: 'Team',          href: '/team',        icon: Users },
      { label: 'Aufgaben',      href: '/tasks',       icon: CheckSquare },
      { label: 'Zeiterfassung', href: '/timesheets',  icon: Clock },
      { label: 'Dokumente',     href: '/documents',   icon: FolderOpen },
    ],
  },
  {
    label: 'KI & Analyse',
    icon: Brain,
    items: [
      { label: 'KI-Opportunities', href: '/ai-opportunities', icon: Brain },
      { label: 'News Monitoring',  href: '/news',             icon: Newspaper },
      { label: 'Skill-Matching',   href: '/skills',           icon: GraduationCap },
    ],
  },
  {
    label: 'Fi & Co',
    icon: Receipt,
    items: [
      { label: 'Reisekosten',        href: '/expenses',          icon: Receipt },
      { label: 'Materialkosten',     href: '/material-costs',    icon: ShoppingCart },
      { label: 'Ausgangsrechnungen', href: '/invoices',          icon: FileSpreadsheet },
      { label: 'Eingangsrechnungen', href: '/incoming-invoices', icon: ArrowDownToLine },
    ],
  },
  {
    label: 'Buchhaltung',
    icon: Calculator,
    items: [
      { label: 'Buchhaltung',   href: '/buchhaltung',  icon: Calculator },
      { label: 'Finanzplanung', href: '/finanzplanung', icon: TrendingUp },
    ],
  },
  {
    label: 'Personal',
    icon: CalendarOff,
    items: [
      { label: 'Abwesenheiten',  href: '/leave',          icon: CalendarOff },
      { label: 'Lohnverwaltung', href: '/lohnverwaltung', icon: Banknote },
    ],
  },
  {
    label: 'Automatisierung',
    icon: Zap,
    items: [
      { label: 'Workflows', href: '/workflows', icon: Zap },
    ],
  },
  {
    label: 'Einstellungen',
    icon: Settings,
    items: [
      // ── System (Admin only) ────────────────────────────────────────────────
      { label: 'Kategorien',     href: '/settings?tab=categories',         icon: Tag,           adminOnly: true, section: 'System' },
      { label: 'Integrationen',  href: '/settings?tab=connections',        icon: Link2,         adminOnly: true },
      { label: 'KI-Verbindung',  href: '/settings?tab=llm',               icon: Brain,         adminOnly: true },
      // ── Akquise ───────────────────────────────────────────────────────────
      { label: 'Quoten',         href: '/settings?tab=quoten',             icon: BarChart3,     acquisitionOnly: true, section: 'Akquise' },
      { label: 'Akquise-Info',   href: '/settings?tab=info',               icon: Building2,     acquisitionOnly: true },
      { label: 'Branchen',       href: '/settings?tab=branchen',           icon: LayoutGrid,    acquisitionOnly: true },
      { label: 'Förderungen',    href: '/settings?tab=foerderung',         icon: Banknote,      acquisitionOnly: true },
      { label: 'Benachricht.',   href: '/settings?tab=benachrichtigungen', icon: Bell,          acquisitionOnly: true },
      { label: 'Kampagnen',      href: '/settings?tab=campaigns',          icon: Megaphone,     acquisitionOnly: true },
      { label: 'Schritt-Bibl.', href: '/settings?tab=steps',              icon: BookOpen,      acquisitionOnly: true },
      { label: 'Danger Zone',    href: '/settings?tab=system',             icon: AlertTriangle, adminOnly: true, acquisitionOnly: true },
    ],
  },
]

const ADMIN_GROUP = {
  label: 'Admin',
  icon: UserCog,
  items: [
    { label: 'Benutzerverwaltung',  href: '/admin',             icon: UserCog,     alwaysShow: true },
    { label: 'CRM-Profil',          href: '/crm-profil',        icon: ShieldCheck, alwaysShow: true },
    { label: 'Pakete & Leistungen', href: '/pakete-leistungen', icon: Package,     alwaysShow: true },
  ],
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────
export default function Sidebar() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const user = getUser()
  const isAdmin = user?.role === 'admin'
  const { can, loading: permsLoading, perms } = usePermissions()
  const [, setProfileTick] = useState(0)
  const [profileReady, setProfileReady] = useState(false)
  const [flyout, setFlyout] = useState(null) // { label, items, top }
  const closeTimer = useRef(null)

  useEffect(() => {
    setProfileReady(true)
    const bump = () => setProfileTick((v) => v + 1)
    window.addEventListener(CRM_PROFILE_EVENT, bump)
    window.addEventListener('storage', bump)
    return () => {
      window.removeEventListener(CRM_PROFILE_EVENT, bump)
      window.removeEventListener('storage', bump)
    }
  }, [])

  // Flyout schließen wenn Route wechselt
  useEffect(() => { setFlyout(null) }, [pathname])

  function openFlyout(group, el) {
    clearTimeout(closeTimer.current)
    const rect = el.getBoundingClientRect()
    const itemHeight = 36
    const sections = new Set(group.items.map((i) => i.section).filter(Boolean)).size
    const panelH = group.items.length * itemHeight + sections * 28 + 56
    const maxH = window.innerHeight * 0.9
    const top = Math.max(8, Math.min(rect.top, window.innerHeight - Math.min(panelH, maxH) - 8))
    setFlyout({ label: group.label, items: group.items, top })
  }

  function delayClose() {
    closeTimer.current = setTimeout(() => setFlyout(null), 120)
  }

  function cancelClose() {
    clearTimeout(closeTimer.current)
  }

  const AKQUISE_SUBPAGES = new Set([
    'dashboard', 'me', 'import', 'blocklist', 'activities', 'offers',
    'outreach', 'team', 'reporting', 'market', 'capacity', 'bafa',
    'settings', 'contacts', 'tasks', 'documents', 'workflows',
  ])

  function isActive(href) {
    if (href === '/') return pathname === '/'
    if (href === '/akquise') {
      if (pathname === href) return true
      if (!pathname.startsWith('/akquise/')) return false
      const segment = pathname.split('/')[2]
      return Boolean(segment) && !AKQUISE_SUBPAGES.has(segment)
    }
    const hrefPath = href.split('?')[0]
    if (href.includes('?')) {
      // Muss Pfad UND alle Query-Params des hrefs treffen
      if (pathname !== hrefPath) return false
      const hrefPs = new URLSearchParams(href.split('?')[1] || '')
      for (const [key, val] of hrefPs.entries()) {
        if (searchParams.get(key) !== val) return false
      }
      return true
    }
    // Plain-Href: nicht aktiv wenn URL einen ?view=-Subview desselben Pfads hat
    if (!(pathname === hrefPath || pathname.startsWith(hrefPath + '/'))) return false
    if (pathname === hrefPath && searchParams.get('view')) return false
    return true
  }

  const hasGranularAcquisition = Object.keys(perms || {}).some(
    (key) =>
      (key.startsWith('acquisition_') || key.startsWith('sprint_')) &&
      key !== 'acquisition_targets' && key !== 'sprint_targets' &&
      perms[key]?.canView
  )
  const canAcquisition = isAdmin || hasGranularAcquisition || can('acquisition_targets') || can('sprint_targets')

  function isItemVisible(item) {
    if (profileReady && isPathHidden(item.href.split('?')[0])) return false
    // adminOnly: Nicht-Admins ausschließen
    if (item.adminOnly && !isAdmin) return false
    // Admin sieht alle verbleibenden Einträge (inkl. acquisitionOnly)
    if (isAdmin) return true
    if (item.acquisitionOnly && !canAcquisition) return false
    if (item.alwaysShow) return true
    const featureKey = featureKeyFor(item.href.split('?')[0])
    if (!featureKey) return true
    if (permsLoading) return false
    if (can(featureKey)) return true
    const legacyKey = legacyAcquisitionKey(featureKey)
    if (legacyKey && can(legacyKey)) return true
    const altKey = FEATURE_ALT_GATES[item.href]
    if (altKey && can(altKey)) return true
    if (altKey && can(legacyAcquisitionKey(altKey))) return true
    if ((featureKey.startsWith('acquisition_') || altKey) && !hasGranularAcquisition) {
      if (can('acquisition_targets') || can('sprint_targets')) return true
    }
    return false
  }

  const allGroups = [...NAV_GROUPS, ...(isAdmin ? [ADMIN_GROUP] : [])]
  const visibleGroups = allGroups
    .map((g) => ({ ...g, items: g.items.filter(isItemVisible) }))
    .filter((g) => g.items.length > 0)

  const flyoutGroup = flyout ? visibleGroups.find((g) => g.label === flyout.label) : null

  // Klassen-Helfer
  const iconBtn = (active, highlight) =>
    `relative flex items-center justify-center w-10 h-10 rounded-xl transition-colors ${
      active || highlight
        ? 'bg-slate-700 text-white'
        : 'text-slate-400 hover:text-white hover:bg-slate-800'
    }`

  return (
    <>
      {/* ── Schmale Sidebar ── */}
      <aside className="w-16 h-screen bg-slate-900 border-r border-slate-800 flex flex-col shrink-0 overflow-hidden">

        {/* Logo */}
        <div className="flex items-center justify-center h-[62px] border-b border-slate-800 shrink-0">
          <PonturoLogo className="w-8 h-8" />
        </div>

        {/* Navigation */}
        <nav className="flex-1 py-3 flex flex-col items-center gap-1 px-3">

          {/* Pinned: Dashboard + Mein Bereich */}
          {PINNED_ITEMS.map((item) => {
            const Icon = item.icon
            const active = isActive(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-label={item.label}
                className={iconBtn(active, false)}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-blue-400' : ''}`} />
                {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-blue-400 rounded-r-full" />}
              </Link>
            )
          })}

          <div className="w-6 border-t border-slate-700 my-1" />

          {/* Gruppen-Icons → Flyout */}
          {visibleGroups.map((group) => {
            const GroupIcon = group.icon
            const hasActive = group.items.some((item) => isActive(item.href))
            const isFlyoutOpen = flyout?.label === group.label
            return (
              <button
                key={group.label}
                type="button"
                title={group.label}
                aria-label={group.label}
                className={iconBtn(hasActive, isFlyoutOpen)}
                onMouseEnter={(e) => openFlyout(group, e.currentTarget)}
                onMouseLeave={delayClose}
              >
                <GroupIcon className={`w-5 h-5 ${hasActive ? 'text-blue-400' : ''}`} />
                {hasActive && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-blue-400 rounded-r-full" />}
              </button>
            )
          })}
        </nav>

        {/* User */}
        <div className="shrink-0 border-t border-slate-800 py-3 flex flex-col items-center">
          <button
            onClick={logout}
            title={`Abmelden (${user?.name || user?.email || ''})`}
            aria-label="Abmelden"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* ── Flyout-Panel ── */}
      {flyout && flyoutGroup && (
        <div
          className="fixed z-50 flex flex-col bg-slate-800 border border-slate-700/60 shadow-2xl rounded-xl py-2 w-56 flyout-panel max-h-[90vh] overflow-y-auto"
          style={{ left: 68, top: flyout.top }}
          onMouseEnter={cancelClose}
          onMouseLeave={delayClose}
        >
          {/* Gruppen-Titel */}
          <p className="px-3 pb-1.5 pt-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
            {flyout.label}
          </p>

          {/* Items — with optional section headers */}
          <ul className="px-1.5">
            {flyoutGroup.items.map((item, i) => {
              const Icon = item.icon
              // Items with ?tab= params: active only for group icon, not individual highlight
              const active = !item.href.includes('?') && isActive(item.href)
              const prevItem = flyoutGroup.items[i - 1]
              const showSection = item.section && item.section !== prevItem?.section
              return (
                <li key={item.href}>
                  {showSection && (
                    <p className={`px-2.5 text-[10px] font-bold text-slate-500 uppercase tracking-widest ${i === 0 ? 'pt-0.5 pb-1' : 'pt-3 pb-1'}`}>
                      {item.section}
                    </p>
                  )}
                  <Link
                    href={item.href}
                    onClick={() => setFlyout(null)}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[12.5px] font-medium transition-colors mb-0.5 ${
                      active
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                    {active && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}
