'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Utensils, Dumbbell, type LucideIcon } from 'lucide-react'
import useSWR from 'swr'
import LinkPendingLoader from '@/components/LinkPendingLoader'
import { formatDateToString } from '../lib/dateUtils'
import { dashboardFetcher, dashboardKey } from '../dashboard/homeData'
import { createClient } from '../lib/supabase/client'
import { getVerifiedUser } from '../lib/auth-claims'

// Screens check who's signed in before loading their data, and the first
// check fetches the public key that check needs (about 0.2s). Doing it once
// as soon as the tab bar is up means no screen waits for it.
let keyWarmed = false
function warmSignInKey() {
  if (keyWarmed) return
  keyWarmed = true
  void getVerifiedUser(createClient()).catch(() => {})
}

type DashboardData = {
  workoutsByDay?: Record<number, { workoutId: string; clientProgramId: string }[]>
  completedWorkouts?: string[]
}

// The Workout tab goes straight to today's session when Home has already
// loaded it (the same one Home's Start button opens: the next one not done,
// else the first). That skips /workout/today, which has to look the workout
// up from the phone before it can open it. Reads Home's cache; it only
// fetches when finishing a workout asks for that cache to be refreshed.
function useTodayWorkoutHref(mounted: boolean) {
  const key = mounted ? dashboardKey(formatDateToString(new Date())) : null
  // Never fetches by itself (the options below). The fetcher is there so
  // that when finishing a workout refreshes this key and this is the only
  // hook on it (the workout page), the refresh actually happens and the tab
  // moves on to the next session.
  const { data } = useSWR<DashboardData>(key, dashboardFetcher, {
    revalidateOnMount: false,
    revalidateIfStale: false,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  })
  const today = data?.workoutsByDay?.[new Date().getDay()] ?? []
  const done = new Set(data?.completedWorkouts ?? [])
  const w = today.find((x) => !done.has(`${x.workoutId}:${x.clientProgramId}`)) ?? today[0]
  return w ? `/workout/${w.workoutId}?clientProgramId=${w.clientProgramId}` : '/workout/today'
}

// Three tabs in a floating glass pill (Dec 2026 redesign). See-through like
// the cards, so it sits on the aurora as part of the same design, with no
// shadow or shade behind it. Only the open tab's icon and name turn yellow, so
// the yellow stays for the one action on each screen.
//
// All three tabs are loaded ahead (prefetch), so a tap opens the screen at
// once from memory rather than waiting on the server. Next.js keeps each one
// for five minutes, and anything that changes what a tab shows (finishing a
// workout, saving a plan) refreshes them. Tapping a tab also lights it
// straight away and gives a light haptic; if a screen ever isn't ready, only
// a slow one shows the CMPD loader (LinkPendingLoader).
//
// The pill floats above the home indicator: its bottom gap follows the
// safe-area inset (less a little, since the inset already includes room for
// the indicator), with a floor for phones and browsers that report 0.
export default function BottomNav() {
  const pathname = usePathname()
  const [tapped, setTapped] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const workoutHref = useTodayWorkoutHref(mounted)

  useEffect(() => {
    setMounted(true)
    warmSignInKey()
  }, [])
  // Once the route has changed, the real pathname takes over again.
  useEffect(() => setTapped(null), [pathname])

  const tabs: { href: string; label: string; icon: LucideIcon; match: (p: string) => boolean }[] = [
    { href: '/dashboard', label: 'Home', icon: Home, match: (p) => p === '/dashboard' || p === '/' },
    { href: workoutHref, label: 'Workout', icon: Dumbbell, match: (p) => p.startsWith('/workout') },
    { href: '/nutrition', label: 'Nutrition', icon: Utensils, match: (p) => p === '/nutrition' || p.startsWith('/nutrition/') },
  ]

  return (
    <nav
      className="fixed left-0 right-0 z-40 flex justify-center px-6 pointer-events-none"
      style={{ bottom: 'max(calc(env(safe-area-inset-bottom) - 0.5rem), 0.75rem)' }}
    >
      <div className="pointer-events-auto w-full max-w-sm h-16 rounded-full bg-white/[0.08] backdrop-blur-2xl ring-1 ring-inset ring-white/10 flex items-center justify-around">
        {tabs.map(({ href, label, icon: Icon, match }) => {
          const active = tapped ? tapped === href : match(pathname)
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
