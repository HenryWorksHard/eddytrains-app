'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Utensils, Dumbbell, type LucideIcon } from 'lucide-react'
import useSWR from 'swr'
import LinkPendingLoader from '@/components/LinkPendingLoader'
import { formatDateToString } from '../lib/dateUtils'

type DashboardData = {
  workoutsByDay?: Record<number, { workoutId: string; clientProgramId: string }[]>
  completedWorkouts?: string[]
}

// The Workout tab goes straight to today's session when Home has already
// loaded it (the same one Home's Start button opens: the next one not done,
// else the first). That skips /workout/today, which has to look the workout
// up from the phone before it can open it. Read from Home's cache only: no
// request is made here, and finishing a workout refreshes that cache.
function useTodayWorkoutHref(mounted: boolean) {
  const key = mounted ? `/api/dashboard?today=${formatDateToString(new Date())}` : null
  const { data } = useSWR<DashboardData>(key, null, {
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
// Tapping a tab lights it straight away, before the next page arrives, so the
// switch feels instant; the page itself swaps in when it's ready, and only a
// slow one shows the CMPD loader (LinkPendingLoader).
//
// The pill floats above the home indicator: its bottom gap follows the
// safe-area inset (less a little, since the inset already includes room for
// the indicator), with a floor for phones and browsers that report 0.
export default function BottomNav() {
  const pathname = usePathname()
  const [tapped, setTapped] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const workoutHref = useTodayWorkoutHref(mounted)

  useEffect(() => setMounted(true), [])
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
