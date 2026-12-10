'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '../../lib/supabase/client'
import BottomNav from '../../components/BottomNav'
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

    findTodayWorkout()
  }, [router])

  // Show loading skeleton immediately. Transparent so the page backdrop
  // shows through; matches the workout screen's header and cards.
  return (
    <div className="min-h-screen pb-nav">
      <header className="px-5 pt-4 animate-pulse">
        <div className="flex items-center justify-between">
          <div className="w-[38px] h-[38px] rounded-full bg-white/10"></div>
          <div className="h-4 w-28 bg-white/10 rounded-full"></div>
          <div className="w-[38px]"></div>
        </div>
        <div className="flex gap-[5px] mt-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="flex-1 h-[5px] rounded-full bg-white/10"></div>
          ))}
        </div>
        <div className="mt-5 space-y-2">
          <div className="h-3.5 bg-white/10 rounded-full w-32"></div>
          <div className="h-5 bg-white/10 rounded-full w-52"></div>
        </div>
      </header>

      <main className="px-4 pt-5 animate-pulse">
        <div className="space-y-2.5">
          <div className="h-64 bg-white/[0.075] rounded-3xl"></div>
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-14 bg-white/[0.075] rounded-3xl"></div>
          ))}
        </div>
      </main>

      <BottomNav />
    </div>
  )
}
