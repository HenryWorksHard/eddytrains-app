'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '../../lib/supabase/client'
import BottomNav from '../../components/BottomNav'
import CmpdLoader from '@/components/CmpdLoader'
import { entitlementOrFilter, notStarted } from '@/app/lib/entitlements'
import { formatDateToString, parseLocalDate } from '@/app/lib/dateUtils'

export default function TodayWorkoutPage() {
  const router = useRouter()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    const findTodayWorkout = async () => {
      const supabase = createClient()
      
      const user = await getVerifiedUser(supabase)
      if (!user) {
        router.push('/login')
        return
      }

      const now = new Date()
      const todayDayOfWeek = now.getDay()
      // The phone's own date, not UTC: in Australia the UTC date is still
      // yesterday until mid-morning.
      const today = formatDateToString(now)
      const todayLocal = parseLocalDate(today)

      const { data: clientPrograms } = await supabase
        .from('client_programs')
        .select(`
          id,
          start_date,
          source,
          programs (
            program_workouts (
              id,
              day_of_week,
              week_number,
              parent_workout_id
            )
          )
        `)
        .eq('client_id', user.id)
        .eq('is_active', true)
        .or(entitlementOrFilter(today))
        .order('start_date', { ascending: false })
        .limit(5)

      if (clientPrograms) {
        for (const cp of clientPrograms) {
          // Bought and not begun: nothing is due yet, and Home says when.
          if (notStarted(cp, today)) continue
          const program = (Array.isArray(cp.programs) ? cp.programs[0] : cp.programs) as {
            program_workouts?: {
              id: string
              day_of_week: number | null
              week_number: number | null
              parent_workout_id: string | null
            }[]
          } | null

          if (program?.program_workouts) {
            // This program's current week, worked out the same way as
            // /api/dashboard (from its own start date, capped at its last
            // week). Without it a multi-week program served week 1's workout
            // for today's weekday whatever week the client was in.
            const maxWeek = Math.max(1, ...program.program_workouts.map((w) => w.week_number || 1))
            let week = 1
            const startStr = (cp as { start_date?: string | null }).start_date
            if (startStr) {
              const start = parseLocalDate(startStr)
              if (todayLocal >= start) {
                // Round: across a daylight-saving change a local-midnight gap is an
                // hour short or long, and flooring put the program's start weekday
                // in the previous week.
                const days = Math.round((todayLocal.getTime() - start.getTime()) / 86_400_000)
                week = Math.min(Math.floor(days / 7) + 1, maxWeek)
              }
            }
            const workout = program.program_workouts.find(
              w => w.day_of_week === todayDayOfWeek && !w.parent_workout_id && (w.week_number || 1) === week
            )
            if (workout) {
              router.replace(`/workout/${workout.id}?clientProgramId=${cp.id}`)
              return
            }
          }
        }
      }

      // No workout today
      router.replace('/dashboard')
    }

    // A failed lookup (no signal, expired session) goes Home rather than
    // leaving the loader up with no way out.
    findTodayWorkout().catch((e) => {
      console.error('[workout/today] lookup failed', e)
      router.replace('/dashboard')
    })
  }, [router])

  // While today's workout is looked up, show the CMPD loader like every
  // other longer load. Most taps skip this page: the tab bar links straight
  // to today's session once Home has loaded it.
  return (
    <div className="min-h-screen pb-nav">
      <CmpdLoader />
      <BottomNav />
    </div>
  )
}
