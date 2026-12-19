'use client'

import { useEffect, useState, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { usePathname, useRouter } from 'next/navigation'
import {
  Menu,
  Dumbbell,
  Calendar,
  TrendingUp,
  User,
  HelpCircle,
  Instagram,
  ClipboardList,
  Target,
  LogOut,
  Shield,
  Star,
  type LucideIcon,
} from 'lucide-react'
import { createClient } from '../lib/supabase/client'
import { signOutAndClear } from '../lib/auth-helpers'
import { acquireLoader, releaseLoader } from '@/components/loaderOverlay'
import { preload, useSWRConfig } from 'swr'
import { formatDateToString } from '../lib/dateUtils'
import { nativePlatform } from '@/lib/native'
import { APP_STORE_REVIEW_URL } from '../lib/app-store'
import { noteRatedFromMenu } from '../lib/review-prompt'

// The data behind the heavier menu screens, with the same keys and the same
// fetch as those screens use, so starting it here means the screen finds it
// ready (or on its way) when it opens.
const menuDataFetcher = (url: string) =>
  fetch(url).then((res) => {
    if (!res.ok) throw new Error('Failed to fetch')
    return res.json()
  })
function menuDataKeys(): string[] {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return [
    `/api/log?today=${formatDateToString(new Date())}`,
    `/api/progress?tz=${encodeURIComponent(tz)}`,
    '/api/programs',
  ]
}

interface SlideOutMenuProps {
  isOpen: boolean
  onClose: () => void
}

// The menu is a sheet that slides up from the bottom (Dec 2026 redesign):
// the main places as big tiles in thumb reach, the rest as small links, then
// sign out. Home isn't here because it's a tab in the bottom bar.
// The name SlideOutMenu is kept so the pages that use it don't change.
const tiles: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/log', label: 'Workout log', icon: ClipboardList },
  { href: '/programs', label: 'Programs', icon: Dumbbell },
  { href: '/schedule', label: 'Schedule', icon: Calendar },
  { href: '/progress', label: 'Progress', icon: TrendingUp },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/profile', label: 'Profile', icon: User },
]

const links: { href: string; label: string; icon: LucideIcon; external?: boolean }[] = [
  { href: 'mailto:contact@cmpdcollective.com', label: 'Contact support', icon: HelpCircle, external: true },
  { href: 'https://www.instagram.com/eddytrains/', label: 'Instagram', icon: Instagram, external: true },
  { href: '/privacy', label: 'Privacy policy', icon: Shield },
]

export function SlideOutMenu({ isOpen, onClose }: SlideOutMenuProps) {
  const pathname = usePathname()
  const router = useRouter()
  const supabase = createClient()
  const [mounted, setMounted] = useState(false)
  // Rate CMPD only in the iPhone app: Apple's review link fails for anyone
  // who hasn't downloaded it, which is most people using the website.
  const [iosApp, setIosApp] = useState(false)

  useEffect(() => {
    setMounted(true)
    setIosApp(nativePlatform() === 'ios')
  }, [])

  const handleSignOut = async () => {
    // signOutAndClear also POSTs to /api/auth/sign-out-cleanup which
    // deletes the impersonation + profile-cache cookies that
    // supabase.auth.signOut() doesn't touch (audit fix, 2026-08-23).
    await signOutAndClear(supabase)
    // A full page load, not router.push: the in-memory SWR cache would
    // otherwise survive, and the next person to sign in on this phone would
    // briefly see this account's Home, meals and workout.
    window.location.replace('/login')
  }

  // Close when the route changes
  useEffect(() => {
    if (isOpen) onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  // Opening the menu loads its screens in the background, so a tap usually
  // opens one at once. The tapped tile lights up straight away, and a screen
  // still not there after 0.8s brings up the CMPD loader, like the tab bar.
  const [tapped, setTapped] = useState<string | null>(null)
  const [navigating, startNavigation] = useTransition()
  const { cache } = useSWRConfig()
  useEffect(() => {
    if (!isOpen) {
      setTapped(null)
      return
    }
    for (const { href } of tiles) router.prefetch(href)
    router.prefetch('/privacy')
    // Their data too, once per session (anything already loaded is skipped).
    for (const key of menuDataKeys()) {
      if (cache.get(key)?.data === undefined) preload(key, menuDataFetcher)
    }
  }, [isOpen, router, cache])
  useEffect(() => {
    if (!navigating) return
    acquireLoader(800)
    return () => releaseLoader()
  }, [navigating])
  const go = (href: string) => {
    setTapped(href)
    startNavigation(() => router.push(href))
  }

  // Close on Escape, and stop the page scrolling under the sheet
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    if (isOpen) {
      document.addEventListener('keydown', handleEscape)
      document.body.style.overflow = 'hidden'
    }
    return () => {
      document.removeEventListener('keydown', handleEscape)
      document.body.style.overflow = ''
    }
  }, [isOpen, onClose])

  if (!mounted) return null

  // Portalled to <body> so a header with a blur or transform can't trap the
  // fixed sheet inside it.
  return createPortal(
    <>
      <div
        className={`fixed inset-0 z-[70] bg-black/45 backdrop-blur-md transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        aria-hidden={!isOpen}
        className={`fixed left-0 right-0 bottom-0 z-[71] rounded-t-[34px] bg-[rgba(24,24,24,0.72)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] px-[18px] pt-3 transition-transform duration-300 ease-out ${
          isOpen ? 'translate-y-0' : 'translate-y-full'
        }`}
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom) + 0.5rem), 1.5rem)' }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="block mx-auto mb-[18px] w-10 h-[5px] rounded-full bg-white/25"
        />

        <div className="grid grid-cols-2 gap-2.5">
          {tiles.map(({ href, label, icon: Icon }) => {
            const active = tapped ? tapped === href : pathname === href || pathname.startsWith(href + '/')
            return (
              <button
                key={href}
                type="button"
                onClick={() => go(href)}
                className={`h-[92px] rounded-[22px] bg-white/[0.08] p-4 flex flex-col justify-between items-start text-left active:scale-[0.97] transition-transform ${
                  active ? 'ring-1 ring-inset ring-yellow-400/60' : ''
                }`}
              >
                <Icon className="w-6 h-6 text-yellow-400" />
                <span className="text-base font-semibold text-white">{label}</span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap gap-2 mt-4">
          {iosApp && (
            // Opens the App Store's write-a-review screen. The app's shell
            // hands any link off the site to iOS, which opens the App Store,
            // so this works on builds without the rating plugin too.
            <a
              href={APP_STORE_REVIEW_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                noteRatedFromMenu()
                onClose()
              }}
              className="h-9 px-3.5 rounded-full bg-white/[0.08] inline-flex items-center gap-1.5 text-[13.5px] text-zinc-400 active:scale-95 transition-transform"
            >
              <Star className="w-[15px] h-[15px] text-yellow-400" />
              Rate CMPD
            </a>
          )}
          {links.map(({ href, label, icon: Icon, external }) =>
            external ? (
              <a
                key={href}
                href={href}
                target={href.startsWith('http') ? '_blank' : undefined}
                rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
                onClick={onClose}
                className="h-9 px-3.5 rounded-full bg-white/[0.08] inline-flex items-center gap-1.5 text-[13.5px] text-zinc-400 active:scale-95 transition-transform"
              >
                <Icon className="w-[15px] h-[15px]" />
                {label}
              </a>
            ) : (
              <button
                key={href}
                type="button"
                onClick={() => go(href)}
                className="h-9 px-3.5 rounded-full bg-white/[0.08] inline-flex items-center gap-1.5 text-[13.5px] text-zinc-400 active:scale-95 transition-transform"
              >
                <Icon className="w-[15px] h-[15px]" />
                {label}
              </button>
            ),
          )}
        </div>

        <div className="flex justify-center mt-5">
          <button
            type="button"
            onClick={handleSignOut}
            className="h-11 px-4 inline-flex items-center gap-2.5 text-zinc-400 font-medium active:text-white"
          >
            <LogOut className="w-5 h-5" />
            Sign out
          </button>
        </div>
      </div>
    </>,
    document.body,
  )
}

// The menu button: a round glass button, same size and look as the back
// buttons, so it stays readable when it floats over content.
export function HamburgerButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-[38px] h-[38px] rounded-full bg-white/10 backdrop-blur-md text-zinc-300 flex items-center justify-center active:scale-95 transition-transform"
      aria-label="Open menu"
    >
      <Menu className="w-5 h-5" />
    </button>
  )
}
