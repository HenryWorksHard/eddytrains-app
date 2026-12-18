'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import { signOutAndClear } from '@/app/lib/auth-helpers'
import { useTheme } from './ThemeProvider'
import {
  LayoutDashboard,
  Users,
  Dumbbell,
  Calendar,
  Settings,
  LogOut,
  ChevronRight,
  Apple,
  Bell,
  Sun,
  Moon,
  CreditCard,
  Building2,
  Shield,
  UserCheck,
  Mail,
  Inbox,
  Menu,
  X,
} from 'lucide-react'
import { useState, useEffect } from 'react'
import { ArrowLeft } from 'lucide-react'
import BrandMark from './BrandMark'

// Super Admin nav (Louis only - platform control)
const superAdminNavItems = [
  { name: 'Platform', href: '/platform', icon: Shield },
  { name: 'Enquiries', href: '/enquiries', icon: Inbox },
  { name: 'Companies', href: '/platform/companies', icon: Building2 },
  { name: 'Trainers', href: '/platform/trainers', icon: UserCheck },
  { name: 'Emails', href: '/platform/emails', icon: Mail },
  { name: 'Settings', href: '/settings', icon: Settings },
]

// Company Admin nav (gym owners - no billing, just management)
const companyAdminNavItems = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Trainers', href: '/company/trainers', icon: UserCheck },
  { name: 'All Clients', href: '/company/clients', icon: Users },
  { name: 'Enquiries', href: '/enquiries', icon: Inbox },
  { name: 'Programs', href: '/programs', icon: Dumbbell },
  { name: 'Settings', href: '/settings', icon: Settings },
]

// Trainer nav (under company - no billing)
const trainerNavItems = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Clients', href: '/users', icon: Users },
  { name: 'Enquiries', href: '/enquiries', icon: Inbox },
  { name: 'Programs', href: '/programs', icon: Dumbbell },
  { name: 'Nutrition', href: '/nutrition', icon: Apple },
  { name: 'Settings', href: '/settings', icon: Settings },
]

// Solo trainer gets billing option
const soloTrainerNavItems = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Clients', href: '/users', icon: Users },
  { name: 'Enquiries', href: '/enquiries', icon: Inbox },
  { name: 'Programs', href: '/programs', icon: Dumbbell },
  { name: 'Nutrition', href: '/nutrition', icon: Apple },
  { name: 'Billing', href: '/billing', icon: CreditCard },
  { name: 'Settings', href: '/settings', icon: Settings },
]

/**
 * The organisation's mark in the sidebar.
 *
 * Shows the uploaded logo to everyone in the org, not just whoever uploaded
 * it — /api/me returns it for any member. The gradient initial is only a
 * fallback for an org that has not uploaded one, and for a logo URL that
 * fails to load, which is why onError clears it rather than leaving a
 * broken image in the corner of every page.
 */
function OrgMark({ name, logoUrl, size }: { name: string; logoUrl: string | null; size: 'sm' | 'md' }) {
  const [broken, setBroken] = useState(false)
  const box = size === 'md' ? 'w-10 h-10 rounded-xl' : 'w-7 h-7 rounded-md shrink-0'

  if (logoUrl && !broken) {
    return (
      <div className={`${box} overflow-hidden bg-black`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={name}
          className="w-full h-full object-contain"
          onError={() => setBroken(true)}
        />
      </div>
    )
  }
  return (
    <div className={`${box} bg-gradient-to-br from-yellow-400 to-yellow-500 flex items-center justify-center`}>
      <span className={`text-black font-bold${size === 'sm' ? ' text-xs' : ''}`}>
        {name.charAt(0).toUpperCase()}
      </span>
    </div>
  )
}

const ROLE_CACHE_KEY = 'cmpd:sidebar-cache'

type CachedSidebarState = {
  role: string
  orgName: string
  // Optional, because a cache written before logos existed will not have it.
  orgLogoUrl?: string | null
  isSoloTrainer: boolean
  isImpersonating: boolean
  impersonatedOrgName: string
  // Optional, because older caches won't have it.
  canSeeEnquiries?: boolean
}

function loadCachedState(): CachedSidebarState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(ROLE_CACHE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as CachedSidebarState
  } catch {
    return null
  }
}

export default function Sidebar() {
  const pathname = usePathname()
  const router = useRouter()
  const supabase = createClient()
  const { theme, toggleTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  // roleLoaded gates rendering of role-dependent UI so we don't flash the
  // default "trainer" view to a super admin before /api/me resolves.
  // On first render we hydrate from localStorage cache to kill the flash for
  // returning sessions; first-ever visit still waits for the API.
  const cached = loadCachedState()
  const [roleLoaded, setRoleLoaded] = useState(cached !== null)
  const [userRole, setUserRole] = useState<string>(cached?.role || 'trainer')
  const [isSoloTrainer, setIsSoloTrainer] = useState(cached?.isSoloTrainer ?? false)
  const [orgName, setOrgName] = useState<string>(cached?.orgName || 'CMPD')
  const [orgLogoUrl, setOrgLogoUrl] = useState<string | null>(cached?.orgLogoUrl ?? null)
  const [isImpersonating, setIsImpersonating] = useState(cached?.isImpersonating ?? false)
  const [impersonatedOrgName, setImpersonatedOrgName] = useState<string>(cached?.impersonatedOrgName || '')
  const [canSeeEnquiries, setCanSeeEnquiries] = useState<boolean>(cached?.canSeeEnquiries ?? false)
  const [isTrialing, setIsTrialing] = useState(false)
  const [trialDaysLeft, setTrialDaysLeft] = useState(0)
  const [hasPlanSelected, setHasPlanSelected] = useState(false)
  const [selectedTier, setSelectedTier] = useState<string>('')

  useEffect(() => {
    setMounted(true)

    // Single source of truth: /api/me returns role, effective org, and impersonation state.
    async function loadMe() {
      try {
        const response = await fetch('/api/me')
        if (!response.ok) {
          const user = await getVerifiedUser(supabase)
          if (!user) {
            router.push('/login')
            return
          }
          setUserRole('trainer')
          setRoleLoaded(true)
          return
        }

        const data = await response.json()
        const nextRole = data.role || 'trainer'
        const nextOrgName = data.orgName || 'CMPD'
        const nextOrgLogoUrl = data.orgLogoUrl ?? null
        const nextSolo = data.role === 'trainer' ? !data.companyId : false
        const nextImpersonating = !!data.impersonating
        const nextImpersonatedOrgName = data.impersonating?.orgName || ''
        const nextCanSeeEnquiries = data.canSeeEnquiries === true

        setUserRole(nextRole)
        setOrgName(nextOrgName)
        setOrgLogoUrl(nextOrgLogoUrl)
        setIsSoloTrainer(nextSolo)
        setIsImpersonating(nextImpersonating)
        setImpersonatedOrgName(nextImpersonatedOrgName)
        setCanSeeEnquiries(nextCanSeeEnquiries)
        setRoleLoaded(true)

        try {
          localStorage.setItem(
            ROLE_CACHE_KEY,
            JSON.stringify({
              role: nextRole,
              orgName: nextOrgName,
              orgLogoUrl: nextOrgLogoUrl,
              isSoloTrainer: nextSolo,
              isImpersonating: nextImpersonating,
              impersonatedOrgName: nextImpersonatedOrgName,
              canSeeEnquiries: nextCanSeeEnquiries,
            } satisfies CachedSidebarState)
          )
        } catch {
          // localStorage may be unavailable (private mode, quota); silently skip
        }
      } catch (error) {
        console.error('Error loading /api/me:', error)
        setRoleLoaded(true)
      }
    }
    loadMe()
  }, [supabase, router])

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false)
  }, [pathname])
  
  // Determine which nav items to show
  const getNavItems = () => {
    if (isImpersonating) {
      return trainerNavItems // When impersonating, show trainer view
    }
    switch (userRole) {
      case 'super_admin':
        return superAdminNavItems
      case 'company_admin':
        return companyAdminNavItems
      case 'trainer':
        return isSoloTrainer ? soloTrainerNavItems : trainerNavItems
      default:
        return trainerNavItems
    }
  }
  
  // The enquiries inbox belongs to CMPD's own org; other tenants' coaches
  // would only get a Forbidden page.
  const navItems = getNavItems().filter((item) => item.href !== '/enquiries' || canSeeEnquiries)
  
  const getPortalLabel = () => {
    if (isImpersonating) return 'Viewing as Trainer'
    switch (userRole) {
      case 'super_admin': return 'Super Admin'
      case 'company_admin': return 'Company Portal'
      case 'trainer': return isSoloTrainer ? 'Trainer Portal' : 'Trainer'
      default: return 'Portal'
    }
  }

  const handleSignOut = async () => {
    // signOutAndClear ALSO clears the impersonation + profile-cache
    // cookies that supabase.auth.signOut() doesn't touch (audit fix,
    // 2026-08-23). Critical here since super-admins impersonate — leaving
    // the impersonation cookie would let the next super-admin who signs
    // in on this browser inherit the current impersonation.
    await signOutAndClear(supabase)
    router.push('/login')
    router.refresh()
  }

  const handleBackToPlatform = async () => {
    // Wait for the server to actually clear the cookie before navigating,
    // otherwise a stale cookie can still scope requests to the impersonated org.
    const res = await fetch('/api/impersonate', { method: 'DELETE' })
    if (!res.ok) {
      alert('Could not exit impersonation. Please try again.')
      return
    }
    setIsImpersonating(false)
    setImpersonatedOrgName('')
    router.push('/platform')
    router.refresh()
  }

  // Sidebar content (shared between desktop and mobile)
  const SidebarContent = () => (
    <>
      {/* Back to Platform button when impersonating */}
      {isImpersonating && (
        <button
          onClick={handleBackToPlatform}
          className="flex items-center gap-2 px-4 py-3 bg-yellow-400/10 text-yellow-400 hover:bg-yellow-400/20 transition-colors border-b border-zinc-800"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-sm font-medium">Back to Platform</span>
        </button>
      )}
      
      {/* Logo — hidden until /api/me resolves to avoid flashing wrong brand/role */}
      <div className="p-6 border-b border-zinc-800">
        {roleLoaded ? (
          <Link href={userRole === 'super_admin' && !isImpersonating ? "/platform" : "/dashboard"} className="flex items-center gap-3">
            {userRole === 'super_admin' && !isImpersonating ? (
              <BrandMark size="md" />
            ) : (
              <OrgMark
                name={isImpersonating ? impersonatedOrgName : orgName}
                logoUrl={orgLogoUrl}
                size="md"
              />
            )}
            <div>
              <h1 className="font-bold text-white truncate max-w-[140px]">
                {isImpersonating ? impersonatedOrgName : (userRole === 'super_admin' ? 'CMPD' : orgName)}
              </h1>
              <p className="text-xs text-zinc-500">{getPortalLabel()}</p>
            </div>
          </Link>
        ) : (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-800 animate-pulse" />
            <div className="space-y-2">
              <div className="w-24 h-3 bg-zinc-800 rounded animate-pulse" />
              <div className="w-16 h-2 bg-zinc-800 rounded animate-pulse" />
            </div>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-4 space-y-1">
        {roleLoaded
          ? navItems.map((item) => {
              const isActive = pathname.startsWith(item.href)
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${
                    isActive
                      ? 'bg-yellow-400/10 text-yellow-400 border border-yellow-400/20'
                      : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <item.icon className="w-5 h-5" />
                  <span className="font-medium">{item.name}</span>
                  {isActive && <ChevronRight className="w-4 h-4 ml-auto" />}
                </Link>
              )
            })
          : Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3 rounded-xl">
                <div className="w-5 h-5 bg-zinc-800 rounded animate-pulse" />
                <div className="w-20 h-3 bg-zinc-800 rounded animate-pulse" />
              </div>
            ))}
      </nav>

      {/* Upgrade Banner for Solo Trainers on Trial */}
      {isTrialing && isSoloTrainer && !isImpersonating && (
        <div className="p-4 border-t border-zinc-800">
          <Link
            href="/billing"
            className="block p-3 bg-gradient-to-r from-yellow-400/20 to-yellow-500/10 border border-yellow-400/30 rounded-xl hover:border-yellow-400/50 transition-all"
          >
            <div className="flex items-center gap-2 mb-1">
              <CreditCard className="w-4 h-4 text-yellow-400" />
              <span className="text-sm font-semibold text-yellow-400">Trial · {trialDaysLeft} days</span>
            </div>
            <p className="text-xs text-zinc-400">
              {hasPlanSelected ? (
                <><span className="text-green-400 capitalize">{selectedTier}</span> selected</>
              ) : (
                <>Pick a plan to continue</>
              )}
            </p>
          </Link>
        </div>
      )}

      {/* Theme Toggle & Sign Out */}
      <div className="p-4 border-t border-zinc-800 space-y-2">
        {mounted && (
          <button
            onClick={toggleTheme}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-zinc-400 hover:bg-zinc-800 hover:text-white transition-all"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-5 h-5" />
                <span className="font-medium">Light Mode</span>
              </>
            ) : (
              <>
                <Moon className="w-5 h-5" />
                <span className="font-medium">Dark Mode</span>
              </>
            )}
          </button>
        )}
        <button
          onClick={handleSignOut}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-zinc-400 hover:bg-red-500/10 hover:text-red-400 transition-all"
        >
          <LogOut className="w-5 h-5" />
          <span className="font-medium">Sign Out</span>
        </button>
      </div>
    </>
  )

  return (
    <>
      {/* Mobile Header — matches the client-app pattern: hamburger on the
          left, org chip on the right, sits below the iOS status bar via
          safe-area-inset-top. Background is pure black so it blends with
          the page while staying tappable. */}
      <header
        className="lg:hidden fixed top-0 left-0 right-0 bg-black z-50"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="h-12 flex items-center justify-between px-3">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Open menu"
            className="p-2 -ml-1 text-zinc-300 hover:text-white transition-colors"
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
          {roleLoaded ? (
            <Link
              href={userRole === 'super_admin' && !isImpersonating ? '/platform' : '/dashboard'}
              className="flex items-center gap-2 px-2 py-1 rounded-lg active:bg-zinc-900 transition-colors"
            >
              <span className="text-sm font-semibold text-white truncate max-w-[140px]">
                {isImpersonating ? impersonatedOrgName : (userRole === 'super_admin' ? 'CMPD' : orgName)}
              </span>
              {userRole === 'super_admin' && !isImpersonating ? (
                <BrandMark size="sm" />
              ) : (
                <OrgMark
                  name={isImpersonating ? impersonatedOrgName : orgName}
                  logoUrl={orgLogoUrl}
                  size="sm"
                />
              )}
            </Link>
          ) : (
            <div className="w-7 h-7 rounded-md bg-zinc-800 animate-pulse" />
          )}
        </div>
      </header>

      {/* Mobile Menu Overlay */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Mobile Slide-out Menu */}
      <aside
        className={`lg:hidden fixed top-0 left-0 h-full w-72 bg-zinc-900 border-r border-zinc-800 flex flex-col z-50 transform transition-transform duration-300 ease-out ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        {/* Close button inside menu */}
        <div className="flex justify-end p-3">
          <button
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
            className="p-2 text-zinc-400 hover:text-white transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
        <SidebarContent />
      </aside>

      {/* Desktop Sidebar - Hidden on mobile */}
      <aside className="hidden lg:flex fixed left-0 top-0 h-screen w-64 bg-zinc-900 border-r border-zinc-800 flex-col z-40">
        <SidebarContent />
      </aside>

      {/* Spacer for mobile header (height + safe-area). Without this, page
          content would slide under the fixed header. */}
      <div
        className="lg:hidden"
        style={{ height: 'calc(env(safe-area-inset-top) + 3rem)' }}
      />
    </>
  )
}
