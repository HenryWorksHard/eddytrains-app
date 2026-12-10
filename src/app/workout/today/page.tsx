'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '../../lib/supabase/client'
import BottomNav from '../../components/BottomNav'
import CmpdLoader from '@/components/CmpdLoader'
import { entitlementOrFilter } from '@/app/lib/entitlements'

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

      const todayDayOfWeek = new Date().getDay()
      const today = new Date().toISOString().split('T')[0]

      const { data: clientPrograms } = await supabase
        .from('client_programs')
        .select(`
          id,
          programs (
            program_workouts (
              id,
              day_of_week,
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
          const program = (Array.isArray(cp.programs) ? cp.programs[0] : cp.programs) as {
            program_workouts?: { id: string; day_of_week: number | null; parent_workout_id: string | null }[]
          } | null

          if (program?.program_workouts) {
            const workout = program.program_workouts.find(
              w => w.day_of_week === todayDayOfWeek && !w.parent_workout_id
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
