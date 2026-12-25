'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Calendar, ClipboardList, Dumbbell, Home, Layers, Target, TrendingUp, User, Utensils } from 'lucide-react'
import useSWR from 'swr'
import GlassTabBar, { type TabItem } from './nav/GlassTabBar'
import SideNav, { type SideGroup } from './nav/SideNav'
import { formatDateToString } from '../lib/dateUtils'
import { dashboardFetcher, dashboardKey } from '../dashboard/homeData'
import { createClient } from '../lib/supabase/client'
import { getVerifiedUser } from '../lib/auth-claims'
import { useNutritionAccess } from '../lib/nutrition-access'
import { NUTRITION_LOCKED } from '../nutrition/locked-copy'
import { BUTTON, Sheet } from '@/components/admin/ui'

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

// The rest of the client's places, for the laptop's left menu. On a phone
// these are the tiles in the menu sheet (SlideOutMenu).
const under = (...roots: string[]) => (p: string) => roots.some((r) => p === r || p.startsWith(r + '/'))
const MORE: SideGroup[] = [
  {
    label: 'Training',
    items: [
      { href: '/programs', label: 'Programs', icon: Layers, match: under('/programs') },
      { href: '/schedule', label: 'Schedule', icon: Calendar, match: under('/schedule') },
      { href: '/log', label: 'Workout log', icon: ClipboardList, match: under('/log') },
    ],
  },
  {
    label: 'You',
    items: [
      { href: '/progress', label: 'Progress', icon: TrendingUp, match: under('/progress', '/progress-pictures', '/1rm-tracking') },
      { href: '/goals', label: 'Goals', icon: Target, match: under('/goals') },
      { href: '/profile', label: 'Profile', icon: User, match: under('/profile') },
    ],
  },
]

// The client's three tabs. The bar itself is nav/GlassTabBar, shared with the
// coach and admin side. Nutrition stays in the bar when the coach has it off,
// with a lock, and a tap says who to ask. A laptop or a wide monitor shows the
// same places, and the rest, in the left menu instead (nav/SideNav).
export default function BottomNav() {
  const [mounted, setMounted] = useState(false)
  const workoutHref = useTodayWorkoutHref(mounted)
  const router = useRouter()
  const pathname = usePathname()
  const { on, recheck } = useNutritionAccess()
  const [lockedOpen, setLockedOpen] = useState(false)
  const closeLocked = useCallback(() => setLockedOpen(false), [])

  // Checks again on the tap, in case the coach has only just turned it on:
  // then it opens instead.
  const openLocked = async () => {
    setLockedOpen(true)
    if ((await recheck()) === true) {
      setLockedOpen(false)
      router.push('/nutrition')
    }
  }

  // Switched while they're on the Nutrition page: show the right version.
  const lastOn = useRef(on)
  useEffect(() => {
    const changed = lastOn.current !== undefined && on !== undefined && lastOn.current !== on
    lastOn.current = on
    if (changed && pathname === '/nutrition') router.refresh()
  }, [on, pathname, router])

  useEffect(() => {
    setMounted(true)
    warmSignInKey()
  }, [])

  const tabs: TabItem[] = [
    { href: '/dashboard', label: 'Home', icon: Home, match: (p) => p === '/dashboard' || p === '/' },
    { href: workoutHref, label: 'Workout', icon: Dumbbell, match: (p) => p.startsWith('/workout') },
    { href: '/nutrition', label: 'Nutrition', icon: Utensils, match: (p) => p === '/nutrition' || p.startsWith('/nutrition/'), onLocked: on === false ? openLocked : undefined },
  ]

  return (
    <>
      <GlassTabBar tabs={tabs} />
      <SideNav groups={[{ items: tabs }, ...MORE]} />
      <Sheet open={lockedOpen} onClose={closeLocked} title={NUTRITION_LOCKED.title}>
        <p className="px-1 text-[17px] text-white">{NUTRITION_LOCKED.action}</p>
        <p className="px-1 mt-2 mb-6 text-[15px] text-zinc-400">{NUTRITION_LOCKED.detail}</p>
        <button type="button" onClick={closeLocked} className={BUTTON}>Got it</button>
      </Sheet>
    </>
  )
}
