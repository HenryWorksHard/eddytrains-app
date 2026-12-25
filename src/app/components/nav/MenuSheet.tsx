'use client'

import { useEffect, useState, useTransition, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePathname, useRouter } from 'next/navigation'
import { HelpCircle, Instagram, LogOut, Shield, type LucideIcon } from 'lucide-react'
import { createClient } from '../../lib/supabase/client'
import { signOutAndClear } from '../../lib/auth-helpers'
import { acquireLoader, releaseLoader } from '@/components/loaderOverlay'
import { useAccounts } from '../../lib/accounts'
import AccountSwitcher from './AccountSwitcher'

export type MenuTile = { href: string; label: string; icon: LucideIcon }
export type MenuLink = MenuTile & { external?: boolean }

// The small links under the tiles, the same for everyone.
export const MENU_LINKS: MenuLink[] = [
  { href: 'mailto:contact@cmpdcollective.com', label: 'Contact support', icon: HelpCircle, external: true },
  { href: 'https://www.instagram.com/eddytrains/', label: 'Instagram', icon: Instagram, external: true },
  { href: '/privacy', label: 'Privacy policy', icon: Shield },
]

export const MENU_CHIP =
  'h-9 px-3.5 rounded-full bg-white/[0.08] inline-flex items-center gap-1.5 text-[13.5px] text-zinc-400 active:scale-95 transition-transform'

/**
 * The menu: a sheet that slides up from the bottom (Dec 2026 redesign), with
 * who's signed in (and their other accounts) first, the main places as big
 * tiles in thumb reach, the rest as small links, then sign out. Clients (SlideOutMenu) and coaches and admins (AdminShell) open
 * the same sheet with different tiles.
 */
export default function MenuSheet({
  isOpen,
  onClose,
  tiles,
  links = MENU_LINKS,
  leadingLinks,
}: {
  isOpen: boolean
  onClose: () => void
  tiles: MenuTile[]
  links?: MenuLink[]
  /** Extra chips before the links, for things only one side has. */
  leadingLinks?: ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const supabase = createClient()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const accounts = useAccounts()
  const several = (accounts?.others.length ?? 0) > 0

  // Also drops viewing-as and other leftovers, and opens the next account on
  // this device if there is one (see signOutAndClear).
  const [signingOut, setSigningOut] = useState(false)
  const handleSignOut = async (all: boolean) => {
    setSigningOut(true)
    await signOutAndClear(supabase, { all })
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
  const hrefs = [...tiles, ...links.filter((l) => !l.external)].map((t) => t.href).join(' ')
  useEffect(() => {
    if (!isOpen) {
      setTapped(null)
      return
    }
    for (const href of hrefs.split(' ')) router.prefetch(href)
  }, [isOpen, router, hrefs])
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
        className={`fixed left-0 right-0 bottom-0 z-[71] max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[34px] bg-[rgba(24,24,24,0.72)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] px-[18px] pt-3 transition-transform duration-300 ease-out ${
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

        <AccountSwitcher accounts={accounts} />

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
          {leadingLinks}
          {links.map(({ href, label, icon: Icon, external }) =>
            external ? (
              <a
                key={href}
                href={href}
                target={href.startsWith('http') ? '_blank' : undefined}
                rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
                onClick={onClose}
                className={MENU_CHIP}
              >
                <Icon className="w-[15px] h-[15px]" />
                {label}
              </a>
            ) : (
              <button key={href} type="button" onClick={() => go(href)} className={MENU_CHIP}>
                <Icon className="w-[15px] h-[15px]" />
                {label}
              </button>
            ),
          )}
        </div>

        <div className="flex justify-center gap-2 mt-5">
          <button
            type="button"
            onClick={() => handleSignOut(false)}
            disabled={signingOut}
            className="h-11 px-4 inline-flex items-center gap-2.5 text-zinc-400 font-medium active:text-white disabled:opacity-50"
          >
            <LogOut className="w-5 h-5" />
            Sign out
          </button>
          {several && (
            <button
              type="button"
              onClick={() => handleSignOut(true)}
              disabled={signingOut}
              className="h-11 px-4 inline-flex items-center text-zinc-400 font-medium active:text-white disabled:opacity-50"
            >
              Sign out of all
            </button>
          )}
        </div>
      </div>
    </>,
    document.body,
  )
}
