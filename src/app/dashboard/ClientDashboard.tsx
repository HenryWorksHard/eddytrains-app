'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import BottomNav from '../components/BottomNav'
import ClientDashboardContent from './ClientDashboardContent'
import { formatDateToString } from '../lib/dateUtils'
import DashboardSkeleton from '@/components/skeletons/DashboardSkeleton'
import { useFadeInOnLoad } from '../lib/useFadeInOnLoad'
import {
  GOALS_KEY,
  dashboardFetcher,
  dashboardKey,
  goalsFetcher,
  mealDayFetcher,
  mealsKey,
  readHomeSnapshot,
} from './homeData'

// How long Home waits for the tiles once the main data is in, so it can draw
// everything in one go. Past this it draws without them and they fade in.
const TILE_WAIT_MS = 400

export default function ClientDashboard() {
  const router = useRouter()

  // Coming back to the app on a new day moves Home to it (NativeShell sends
  // 'cmpd:resume'; this re-render picks up the new date).
  const [, setResumedAt] = useState(0)
  useEffect(() => {
    const onResume = () => setResumedAt(Date.now())
    window.addEventListener('cmpd:resume', onResume)
    return () => window.removeEventListener('cmpd:resume', onResume)
  }, [])

  // Pass the client's local "today" so the server anchors the calendar
  // window and "today's completions" to the user's timezone, not Vercel's.
  const today = formatDateToString(new Date())
  const dashboardUrl = dashboardKey(today)

  // Silently persist the client's IANA timezone so trainer-side APIs
  // can use it when displaying this client's data. Only fires once per
  // session per unique timezone — saves a round-trip on every dashboard visit.
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!tz) return
    try {
      const cached = localStorage.getItem('cmpd:tz')
      if (cached === tz) return
      localStorage.setItem('cmpd:tz', tz)
    } catch {
      // localStorage unavailable; still send it
    }
    fetch('/api/me/timezone', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: tz }),
    }).catch(() => {})
  }, [])

  // Today's saved copy of Home (see homeData.ts). Shown while the fresh data
  // loads, so a cold start opens straight onto Home.
  const [snapshot, setSnapshot] = useState<Record<string, unknown> | null>(null)
  useEffect(() => {
    let live = true
    readHomeSnapshot(today).then((s) => {
      if (live) setSnapshot(s)
    })
    return () => {
      live = false
    }
  }, [today])

  // All three start together.
  const { data, error } = useSWR(dashboardUrl, dashboardFetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 300000,
    fallbackData: snapshot?.[dashboardUrl],
  })
  const { data: goalsData, error: goalsError } = useSWR(GOALS_KEY, goalsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300000,
    shouldRetryOnError: false,
    fallbackData: snapshot?.[GOALS_KEY] as Awaited<ReturnType<typeof goalsFetcher>> | undefined,
  })
  const { data: mealDay, error: mealError } = useSWR(mealsKey(today), mealDayFetcher, {
    // Refreshes when the app comes back to the front, so calories logged
    // from the Nutrition tab (or another device) show here.
    revalidateOnFocus: true,
    dedupingInterval: 60000,
    shouldRetryOnError: false,
    fallbackData: snapshot?.[mealsKey(today)] as Awaited<ReturnType<typeof mealDayFetcher>> | undefined,
  })

  useEffect(() => {
    if (error?.message === 'Failed to fetch') {
      fetch(dashboardUrl).then(res => {
        if (res.status === 401) {
          router.push('/login')
        }
      })
    }
  }, [error, router, dashboardUrl])

  // Draw once the tiles are in too, or after a short wait for them.
  const tilesIn = (goalsData !== undefined || !!goalsError) && (mealDay !== undefined || !!mealError)
  const [tileWaitOver, setTileWaitOver] = useState(false)
  useEffect(() => {
    if (!data || tilesIn) return
    const t = setTimeout(() => setTileWaitOver(true), TILE_WAIT_MS)
    return () => clearTimeout(t)
  }, [data, tilesIn])
  const ready = !!data && (tilesIn || tileWaitOver)

  // Content that arrives after the loading state fades in; Home reached
  // from its cache (a tab tap) is simply there.
  const fadeIn = useFadeInOnLoad(ready)

  if (!ready) {
    return <DashboardSkeleton />
  }

  return (
    <div className="min-h-screen pb-nav">
      <div className={fadeIn}>
        <ClientDashboardContent
          // A new day starts its date and greeting afresh.
          key={today}
          firstName={data.firstName}
          workoutsByDay={data.workoutsByDay}
          programCount={data.programCount}
          ended={data.ended}
          starting={data.starting}
          completedWorkouts={data.completedWorkouts}
          scheduleByDay={data.scheduleByDay}
          scheduleByWeekAndDay={data.scheduleByWeekAndDay}
          calendarCompletions={data.calendarCompletions}
          completionsByDate={data.completionsByDate}
          programStartDate={data.programStartDate}
          maxWeek={data.maxWeek}
          programWeekMeta={data.programWeekMeta}
          streak={data.streak ?? 0}
          longestStreak={data.longestStreak ?? 0}
          lastProgressPhotoDate={data.lastProgressPhotoDate ?? null}
          goalsData={goalsData}
          mealDay={mealDay}
        />
      </div>
      <BottomNav />
    </div>
  )
}
