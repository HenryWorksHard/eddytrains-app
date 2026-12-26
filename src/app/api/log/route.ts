import { getVerifiedUser } from '@/app/lib/auth-claims'
import { createClient } from '../../lib/supabase/server'
import { formatDateToString, parseLocalDate } from '../../lib/dateUtils'
import { NextRequest, NextResponse } from 'next/server'
import { entitlementOrFilter, notStarted } from '@/app/lib/entitlements'

export async function GET(request: NextRequest) {
  const supabase = await createClient()

  const user = await getVerifiedUser(supabase)

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const todayParam = searchParams.get('today')
  const todayStr = /^\d{4}-\d{2}-\d{2}$/.test(todayParam || '')
    ? todayParam!
    : formatDateToString(new Date())

  // Get user's active programs with workouts
  const { data: clientPrograms } = await supabase
    .from('client_programs')
    .select(`
      id,
      program_id,
      start_date,
      source,
      duration_weeks,
      programs (
        id,
        name,
        category,
        program_workouts (
          id,
          name,
          day_of_week,
          week_number,
          parent_workout_id,
          workout_exercises (
            id,
            exercise_name,
            exercise_uuid,
            order_index,
            notes,
            superset_group,
            exercise_sets (
              set_number,
              reps,
              intensity_type,
              intensity_value,
              rest_seconds
            )
          )
        )
      )
    `)
    .eq('client_id', user.id)
    .eq('is_active', true)
    .or(entitlementOrFilter())

  const todayLocal = parseLocalDate(todayStr)

  // Compute maxWeek (across all active programs) and programStartDate
  // (earliest active start). Also stash each program's OWN max week so we
  // can compute its individual current week — audit fix (2026-08-23):
  // previously a single currentWeek (from the earliest start) filtered
  // every program, so a brand-new second program showed its Week-N
  // template on day one.
  let maxWeek = 1
  let programStartDate: string | undefined = undefined
  const programMaxWeek = new Map<string, number>()
  if (clientPrograms) {
    for (const cp of clientPrograms) {
      if (cp.start_date && (!programStartDate || cp.start_date < programStartDate)) {
        programStartDate = cp.start_date
      }
      const programData = cp.programs as unknown
      const program = (Array.isArray(programData) ? programData[0] : programData) as {
        program_workouts?: { week_number?: number | null }[]
      } | null
      let thisMax = 1
      program?.program_workouts?.forEach((w) => {
        if (w.week_number) {
          maxWeek = Math.max(maxWeek, w.week_number)
          thisMax = Math.max(thisMax, w.week_number)
        }
      })
      programMaxWeek.set(cp.id, thisMax)
    }
  }

  // Per-program current week (clamped to that program's own last week).
  const currentWeekForProgram = (clientProgramId: string, startDate: string | null): number => {
    if (!startDate) return 1
    const programStart = parseLocalDate(startDate)
    if (todayLocal < programStart) return 1
    const diffDays = Math.floor(
      (todayLocal.getTime() - programStart.getTime()) / (1000 * 60 * 60 * 24)
    )
    const rawWeek = Math.floor(diffDays / 7) + 1
    const pMax = programMaxWeek.get(clientProgramId) ?? 1
    return pMax > 0 ? Math.min(rawWeek, pMax) : rawWeek
  }

  // Back-compat single currentWeek for the response (earliest program).
  let currentWeek = 1
  if (programStartDate) {
    const programStart = parseLocalDate(programStartDate)
    if (todayLocal >= programStart) {
      const diffDays = Math.floor(
        (todayLocal.getTime() - programStart.getTime()) / (1000 * 60 * 60 * 24)
      )
      const rawWeek = Math.floor(diffDays / 7) + 1
      currentWeek = maxWeek > 0 ? Math.min(rawWeek, maxWeek) : rawWeek
    }
  }

  // Build schedule by day of week — each program contributes ONLY its own
  // current-week workouts (or legacy rows with null week_number). Skip
  // finisher children.
  const scheduleByDay: Record<number, any[]> = {}
  // The next bought program to begin, so an empty day can say when it does.
  let starting: { name: string; start_date: string } | null = null

  for (let i = 0; i < 7; i++) {
    scheduleByDay[i] = []
  }

  if (clientPrograms) {
    for (const cp of clientPrograms) {
      const programData = cp.programs as any
      const program = Array.isArray(programData) ? programData[0] : programData
      if (notStarted(cp, todayStr)) {
        if (program && (!starting || cp.start_date < starting.start_date)) starting = { name: program.name, start_date: cp.start_date }
        continue
      }
      const cpCurrentWeek = currentWeekForProgram(cp.id, cp.start_date ?? null)

      if (program?.program_workouts) {
        for (const workout of program.program_workouts) {
          if (workout.parent_workout_id) continue // skip finishers
          if (workout.day_of_week === null) continue

          const wk = workout.week_number
          // Keep legacy rows (null week) + rows for THIS program's current week.
          if (wk !== null && wk !== undefined && wk !== cpCurrentWeek) continue

          const exercises = (workout.workout_exercises || [])
            .sort((a: any, b: any) => a.order_index - b.order_index)
            .map((ex: any) => ({
              id: ex.id,
              name: ex.exercise_name,
              exercise_uuid: ex.exercise_uuid,  // Global exercise ID
              orderIndex: ex.order_index,
              notes: ex.notes,
              supersetGroup: ex.superset_group,
              sets: (ex.exercise_sets || [])
                .sort((a: any, b: any) => a.set_number - b.set_number)
                .map((s: any) => ({
                  setNumber: s.set_number,
                  reps: s.reps,
                  intensityType: s.intensity_type,
                  intensityValue: s.intensity_value
                }))
            }))

          scheduleByDay[workout.day_of_week].push({
            workoutId: workout.id,
            workoutName: workout.name,
            programName: program.name,
            programCategory: program.category || 'strength',
            clientProgramId: cp.id,
            exercises
          })
        }
      }
    }
  }

  return NextResponse.json({
    scheduleByDay,
    starting,
    currentWeek,
    maxWeek,
    programStartDate,
  })
}
