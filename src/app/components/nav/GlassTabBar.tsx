'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Lock, type LucideIcon } from 'lucide-react'
import LinkPendingLoader from '@/components/LinkPendingLoader'

export type TabItem = {
  href: string
  label: string
  icon: LucideIcon
  match: (pathname: string) => boolean
  /** Set when the tab is locked: it shows a lock, and a tap calls this instead of opening the screen. */
  onLocked?: () => void
}

// The floating glass pill at the bottom of every phone screen (Dec 2026
// redesign). On a laptop or a wide monitor the left menu takes over (SideNav).
// One component for everyone: clients get Home, Workout and Nutrition
// (BottomNav), coaches and admins get their own tabs (AdminShell). See-through
// like the cards, so it sits on the aurora as part of the same design, with no
// shadow or shade behind it. Only the open tab's icon and name turn yellow, so
// the yellow stays for the one action on each screen.
//
// The tabs are loaded ahead (prefetch), so a tap opens the screen at once from
// memory rather than waiting on the server. Next.js keeps each one for five
// minutes, and anything that changes what a tab shows (finishing a workout,
// saving a plan) refreshes them. Tapping a tab also lights it straight away
// and gives a light haptic; if a screen ever isn't ready, only a slow one
// shows the CMPD loader (LinkPendingLoader).
//
// The pill floats above the home indicator: its bottom gap follows the
// safe-area inset (less a little, since the inset already includes room for
// the indicator), with a floor for phones and browsers that report 0.
export default function GlassTabBar({ tabs }: { tabs: TabItem[] }) {
  const pathname = usePathname()
  const [tapped, setTapped] = useState<string | null>(null)
  // Once the route has changed, the real pathname takes over again.
  useEffect(() => setTapped(null), [pathname])

  return (
    <nav
      className="lg:hidden fixed left-0 right-0 z-40 flex justify-center px-6 pointer-events-none"
      style={{ bottom: 'max(calc(env(safe-area-inset-bottom) - 0.5rem), 0.75rem)' }}
    >
      <div className="pointer-events-auto w-full max-w-sm h-16 rounded-full bg-white/[0.08] backdrop-blur-2xl ring-1 ring-inset ring-white/10 flex items-center justify-around">
        {tabs.map(({ href, label, icon: Icon, match, onLocked }) => {
          const active = tapped ? tapped === href : match(pathname)
          if (onLocked) {
            return (
              <button
                key={href}
                type="button"
                data-haptic
                onClick={onLocked}
                aria-label={`${label}, locked`}
                className="flex flex-col items-center justify-center gap-0.5 h-full px-5 text-zinc-600 transition-colors tap-target active:scale-95"
              >
                <span className="relative">
                  <Icon className="w-[22px] h-[22px]" />
                  <span className="absolute -top-1.5 -right-2.5 w-[17px] h-[17px] rounded-full bg-zinc-700 text-white flex items-center justify-center">
                    <Lock className="w-[10px] h-[10px]" strokeWidth={2.6} />
                  </span>
                </span>
                <span className="text-[11px] font-medium">{label}</span>
              </button>
            )
          }
          return (
            <Link
              key={href}
              href={href}
              prefetch
              data-haptic
              onClick={() => setTapped(href)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 h-full px-5 transition-colors tap-target active:scale-95 ${
                active ? 'text-yellow-400' : 'text-zinc-500 hover:text-white'
              }`}
            >
              <Icon className="w-[22px] h-[22px]" />
              <span className="text-[11px] font-medium">{label}</span>
              <LinkPendingLoader />
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
