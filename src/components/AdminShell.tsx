'use client'

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import useSWR from 'swr'
import {
  Apple,
  BookOpen,
  Building2,
  Calendar,
  ChevronLeft,
  CreditCard,
  Dumbbell,
  Home,
  Inbox,
  Mail,
  Settings,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import GlassTabBar, { type TabItem } from '@/app/components/nav/GlassTabBar'
import MenuSheet, { type MenuTile } from '@/app/components/nav/MenuSheet'
import SideNav, { type SideGroup } from '@/app/components/nav/SideNav'
import { HamburgerButton } from '@/app/components/SlideOutMenu'
import { useIsNativeApp } from '@/hooks/useIsNativeApp'

// The coach and admin side of the app, in the same frame as the client app
// (Louis, 25 Dec 2026: "look exactly like the user app, just with the
// additional features"). On a phone that's the floating menu button, the tile
// sheet and the glass tab bar. On a laptop or a wide monitor it's the left
// menu (SideNav), because the web shouldn't look like the phone app. All of
// them are the client's own components with different places in them.
//
// Wrap a page or a section's layout in it. It also carries .portal-page, which
// switches on the class mapping at the end of globals.css that gives the older
// admin pages the app's cards, fields and buttons.

type Me = {
  role: string
  orgName: string
  orgLogoUrl: string | null
  isSoloTrainer: boolean
  canSeeEnquiries: boolean
  impersonating: string | null
}

const exact = (href: string) => (p: string) => p === href
const under = (href: string) => (p: string) => p === href || p.startsWith(href + '/')

const T = {
  dashboard: { href: '/dashboard', label: 'Home', icon: Home, match: exact('/dashboard') },
  platform: { href: '/platform', label: 'Home', icon: Home, match: exact('/platform') },
  contacts: { href: '/platform/contacts', label: 'Contacts', icon: Users, match: under('/platform/contacts') },
  enquiries: { href: '/enquiries', label: 'Enquiries', icon: Inbox, match: under('/enquiries') },
  clients: { href: '/users', label: 'Clients', icon: Users, match: under('/users') },
  companyClients: { href: '/company/clients', label: 'Clients', icon: Users, match: under('/company/clients') },
  programs: { href: '/programs', label: 'Programs', icon: Dumbbell, match: under('/programs') },
} satisfies Record<string, TabItem>

const M = {
  enquiries: { href: '/enquiries', label: 'Enquiries', icon: Inbox },
  nutrition: { href: '/nutrition', label: 'Nutrition', icon: Apple },
  schedules: { href: '/schedules', label: 'Schedules', icon: Calendar },
  billing: { href: '/billing', label: 'Billing', icon: CreditCard },
  settings: { href: '/settings', label: 'Settings', icon: Settings },
  companyTrainers: { href: '/company/trainers', label: 'Trainers', icon: UserCheck },
  companies: { href: '/platform/companies', label: 'Companies', icon: Building2 },
  trainers: { href: '/platform/trainers', label: 'Trainers', icon: UserCheck },
  guides: { href: '/platform/guides', label: 'Free guides', icon: BookOpen },
  emails: { href: '/platform/emails', label: 'Account emails', icon: Mail },
} satisfies Record<string, MenuTile>

const side = (...tiles: MenuTile[]): TabItem[] => tiles.map((t) => ({ ...t, match: under(t.href) }))

/** The phone's three tabs and menu tiles, and the laptop's left menu, for whoever is signed in. */
function placesFor(me: Me, native: boolean): { tabs: TabItem[]; tiles: MenuTile[]; groups: SideGroup[] } {
  const enquiries = me.canSeeEnquiries ? [M.enquiries] : []
  if (me.role === 'super_admin' && !me.impersonating) {
    const tabs = [T.platform, T.enquiries, T.contacts]
    return {
      tabs,
      tiles: [M.trainers, M.companies, M.guides, M.emails, M.settings],
      groups: [
        { items: tabs },
        { label: 'Coaches', items: side(M.trainers, M.companies) },
        { label: 'Emails', items: side(M.guides, M.emails) },
        { label: 'Account', items: side(M.settings) },
      ],
    }
  }
  if (me.role === 'company_admin' && !me.impersonating) {
    const tabs = [T.dashboard, T.companyClients, T.programs]
    return {
      tabs,
      tiles: [M.companyTrainers, ...enquiries, M.settings],
      groups: [
        { items: tabs },
        { label: 'Company', items: side(M.companyTrainers, ...enquiries) },
        { label: 'Account', items: side(M.settings) },
      ],
    }
  }
  const tabs = [T.dashboard, T.clients, T.programs]
  // Never a way to pay inside the iOS app (App Store rule).
  const billing = me.isSoloTrainer && !me.impersonating && !native ? [M.billing] : []
  return {
    tabs,
    tiles: [...enquiries, M.nutrition, M.schedules, ...billing, M.settings],
    groups: [
      { items: tabs },
      { label: 'Coaching', items: side(M.schedules, M.nutrition, ...enquiries) },
      { label: 'Account', items: side(...billing, M.settings) },
    ],
  }
}

// The places you open from the tabs or the menu: they get the floating menu
// button. Anything deeper gets a back button instead, like the client app.
const SECTIONS = new Set<string>([
  ...Object.values(T).map((t) => t.href),
  ...Object.values(M).map((t) => t.href),
  '/organisation',
  '/alerts',
])

// The last answer from /api/me, so the right tabs are there on the first
// frame of a cold start instead of after the request.
const CACHE_KEY = 'cmpd:sidebar-cache'
const noopSubscribe = () => () => {}
const readCache = () => {
  try {
    return localStorage.getItem(CACHE_KEY)
  } catch {
    return null
  }
}

const meFetcher = async (): Promise<Me> => {
  const res = await fetch('/api/me')
  if (res.status === 401) {
    window.location.replace('/login')
    throw new Error('signed out')
  }
  if (!res.ok) throw new Error('Could not load your account')
  const d = await res.json()
  const me: Me = {
    role: d.role || 'trainer',
    orgName: d.orgName || 'CMPD',
    orgLogoUrl: d.orgLogoUrl ?? null,
    isSoloTrainer: d.role === 'trainer' && !d.companyId,
    canSeeEnquiries: d.canSeeEnquiries === true,
    impersonating: d.impersonating?.orgName ?? null,
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(me))
  } catch {
    // localStorage may be unavailable (private mode, quota)
  }
  return me
}

function useMe(): Me | null {
  const raw = useSyncExternalStore(noopSubscribe, readCache, () => null)
  const { data } = useSWR('admin-shell:me', meFetcher, { revalidateOnFocus: false, dedupingInterval: 60000 })
  if (data) return data
  if (!raw) return null
  try {
    const c = JSON.parse(raw) as Partial<Me>
    // Caches written by the old sidebar have a different shape.
    return c.role && 'impersonating' in c ? (c as Me) : null
  } catch {
    return null
  }
}

/** The organisation's logo and name, top right on a phone, where the client app has the streak. */
function OrgChip({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className="lg:hidden flex items-center gap-2 text-sm font-medium text-zinc-400">
      {logoUrl && !broken && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="w-6 h-6 rounded-md object-contain bg-black" onError={() => setBroken(true)} />
      )}
      <span className="truncate max-w-[180px]">{name}</span>
    </span>
  )
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const native = useIsNativeApp()
  const me = useMe()
  const [menuOpen, setMenuOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])

  // body is the scroll container and keeps its place between admin pages.
  useEffect(() => {
    document.body.scrollTo?.({ top: 0 })
    window.scrollTo({ top: 0 })
  }, [pathname])

  const { tabs, tiles, groups } = me ? placesFor(me, native) : { tabs: [], tiles: [], groups: [] }
  const isSection = SECTIONS.has(pathname)

  const goBack = () => {
    if (window.history.length > 1) router.back()
    else router.push(pathname.slice(0, pathname.lastIndexOf('/')) || '/dashboard')
  }

  const stopViewingAs = async () => {
    // Wait for the server to clear the cookie before leaving, or a stale one
    // can still scope requests to the other organisation.
    setLeaving(true)
    const res = await fetch('/api/impersonate', { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) {
      setLeaving(false)
      alert('Could not go back to admin. Please try again.')
      return
    }
    // A full load, so nothing cached from their account is left on screen.
    window.location.assign('/platform')
  }

  return (
    <div className="portal-page min-h-screen pb-nav">
      {isSection && (
        <div className="fixed left-4 z-30 float-top">
          <HamburgerButton onClick={() => setMenuOpen(true)} />
        </div>
      )}
      <MenuSheet isOpen={menuOpen} onClose={closeMenu} tiles={tiles} />
      <SideNav groups={groups} note={me && me.role !== 'super_admin' && me.orgName !== 'CMPD' ? me.orgName : undefined} />

      <main className="px-4 pt-2 pb-4">
        <div className={`h-10 flex items-center justify-between gap-3 ${isSection && !me?.impersonating ? 'lg:h-5' : 'lg:mt-3'}`}>
          {isSection ? (
            <span className="w-[38px] lg:w-0 shrink-0" />
          ) : (
            <button
              type="button"
              onClick={goBack}
              aria-label="Back"
              className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-400 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {me?.impersonating ? (
            <button
              type="button"
              onClick={stopViewingAs}
              disabled={leaving}
              className="h-9 pl-3.5 pr-3 rounded-full bg-yellow-400/15 text-yellow-400 text-[13.5px] font-medium inline-flex items-center gap-2 min-w-0 active:scale-95 transition-transform disabled:opacity-60"
            >
              <span className="truncate">Viewing {me.impersonating}</span>
              <X className="w-4 h-4 shrink-0" aria-label="Stop viewing" />
            </button>
          ) : (
            me && me.role !== 'super_admin' && <OrgChip name={me.orgName} logoUrl={me.orgLogoUrl} />
          )}
        </div>

        <div className="pt-2">{children}</div>
      </main>

      {tabs.length > 0 && <GlassTabBar tabs={tabs} />}
    </div>
  )
}
