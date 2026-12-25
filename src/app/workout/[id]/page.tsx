import { getVerifiedUser } from '@/app/lib/auth-claims'
import { createClient } from '../../lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import BottomNav from '../../components/BottomNav'
import CompleteWorkoutButton from './CompleteWorkoutButton'
import WorkoutClient from './WorkoutClient'
import WorkoutHeader from './WorkoutHeader'
import { SessionReveal, WorkoutProgressProvider } from './WorkoutProgress'
import { estimateOneRm } from '../../lib/tonnage'
import { todayInTz } from '@/app/lib/dateUtils'
import { programEnded } from '@/app/lib/entitlements'

// Cache for 30 seconds
export const revalidate = 30

interface ExerciseSet {
  set_number: number
  reps: string
  intensity_type: string
  intensity_value: string
  rest_bracket?: string
  rest_seconds?: number
  weight_type?: string
  notes?: string
  is_custom?: boolean
  cardio_type?: string
  cardio_value?: string
  cardio_unit?: string
  heart_rate_zone?: string
  hyrox_station?: string
  hyrox_distance?: number
  hyrox_unit?: string
  hyrox_target_time?: string
  hyrox_weight_class?: string
}

interface WorkoutExercise {
  id: string
  exercise_id: string
  exercise_name: string
  exercise_uuid?: string  // Links to exercises table for cross-workout history
  order_index: number
  notes?: string
  superset_group?: string
  sets: ExerciseSet[]
  tutorial_url?: string
  tutorial_steps?: string[]
}

interface Client1RM {
  exercise_name: string
  weight_kg: number
}

function find1RM(exerciseName: string, oneRMs: Client1RM[]): number | null {
  const normalizedName = exerciseName.toLowerCase().trim()
  
  const direct = oneRMs.find(rm => rm.exercise_name.toLowerCase() === normalizedName)
  if (direct && direct.weight_kg > 0) return direct.weight_kg
  
  const matchMap: Record<string, string[]> = {
    'squat': ['squat', 'back squat', 'barbell squat'],
    'bench press': ['bench', 'bench press', 'flat bench', 'barbell bench'],
    'deadlift': ['deadlift', 'conventional deadlift', 'barbell deadlift'],
    'overhead press': ['ohp', 'overhead press', 'shoulder press', 'military press'],
    'barbell row': ['row', 'barbell row', 'bent over row', 'bb row'],
    'front squat': ['front squat'],
    'romanian deadlift': ['rdl', 'romanian deadlift', 'stiff leg deadlift'],
    'incline bench press': ['incline bench', 'incline press', 'incline bench press'],
  }
  
  for (const [key, aliases] of Object.entries(matchMap)) {
    if (aliases.some(alias => normalizedName.includes(alias))) {
      const rm = oneRMs.find(r => r.exercise_name.toLowerCase() === key)
      if (rm && rm.weight_kg > 0) return rm.weight_kg
    }
  }
  
  return null
}

export default async function WorkoutDetailPage({ 
  params,
  searchParams 
}: { 
  params: Promise<{ id: string }>
  searchParams: Promise<{ clientProgramId?: string; scheduledDate?: string }>
}) {
  const { id: workoutId } = await params
  const { clientProgramId, scheduledDate } = await searchParams
  const supabase = await createClient()
  
  const user = await getVerifiedUser(supabase)
  
  if (!user) {
    redirect('/login')
  }

  // "Today" has to be resolved in the CLIENT's timezone, not the server's.
  // Vercel runs in UTC, so an Adelaide client training in the evening is
  // already on the next local date — 21:33 UTC is 07:03 the following day for
  // them. Resolving it as UTC here while the browser resolved it locally is
  // what produced two workout_log rows for one session (Chris, Sept 2026):
  // the sets landed on one date and the Complete button created a second,
  // empty log on the other. The empty one was newer, so the app showed no
  // weights and it looked like nothing had saved.
  // Completion check for the date being viewed. It needs the resolved date,
  // and the timezone lookup is only required when the URL didn't carry one.
  const completionFor = (date: string) => {
    let query = supabase
      .from('workout_completions')
      .select('id')
      .eq('client_id', user.id)
      .eq('workout_id', workoutId)
      .eq('scheduled_date', date)
    if (clientProgramId) {
      query = query.eq('client_program_id', clientProgramId)
    }
    return query.maybeSingle()
  }

  // Everything independent runs in ONE parallel round. Previously this page
  // made four sequential trips (timezone -> 6 queries -> every workout_log id
  // -> every set in that history plus the ENTIRE workout_exercises table), so
  // it got slower with every session a client logged.
  const [
    tzResult,
    oneRMsResult,
    pbSetsResult,
    workoutResult,
    finishersResult,
    customSetsResult,
    urlDateCompletionResult,
    myProgramsResult,
  ] = await Promise.all([
    scheduledDate
      ? Promise.resolve({ data: null })
      : supabase.from('profiles').select('timezone').eq('id', user.id).maybeSingle(),

    // User's 1RMs
    supabase
      .from('client_1rms')
      .select('exercise_name, weight_kg')
      .eq('client_id', user.id),

    // Every logged set for personal bests, in one query. The exercise name
    // comes from the embedded workout_exercises row instead of loading the
    // whole table, and the owner filter is a join instead of an IN list of
    // every workout_log id the client has ever had.
    supabase
      .from('set_logs')
      .select('weight_kg, reps_completed, exercise_name, swapped_exercise_name, workout_exercises(exercise_name), workout_logs!inner(client_id)')
      .eq('workout_logs.client_id', user.id)
      .not('weight_kg', 'is', null)
      .not('reps_completed', 'is', null),
    
    // Main workout with exercises
    supabase
      .from('program_workouts')
      .select(`
        id,
        name,
        day_of_week,
        notes,
        program_id,
        is_emom,
        emom_interval,
        programs (id, name, emoji),
        workout_exercises (
          id,
          exercise_id,
          exercise_name,
          exercise_uuid,
          order_index,
          notes,
          superset_group,
          exercises:exercise_uuid (id, name, tutorial_url, tutorial_steps, muscle_group, category),
          exercise_sets (
            id, set_number, reps, intensity_type, intensity_value, rest_seconds, rest_bracket,
            weight_type, notes, cardio_type, cardio_value, cardio_unit, heart_rate_zone
          )
        )
      `)
      .eq('id', workoutId)
      .single(),
    
    // Finisher workouts
    supabase
      .from('program_workouts')
      .select(`
        id, name, category, is_emom, emom_interval, is_superset,
        workout_exercises (
          id, exercise_id, exercise_name, exercise_uuid, order_index, notes, superset_group,
          exercises:exercise_uuid (id, name, tutorial_url, tutorial_steps),
          exercise_sets (
            id, set_number, reps, intensity_type, intensity_value, rest_seconds, notes,
            cardio_type, cardio_value, cardio_unit, heart_rate_zone,
            hyrox_station, hyrox_distance, hyrox_unit, hyrox_target_time, hyrox_weight_class
          )
        )
      `)
      .eq('parent_workout_id', workoutId),
    
    // Custom exercise sets (if clientProgramId provided)
    clientProgramId 
      ? supabase.from('client_exercise_sets').select('*').eq('client_program_id', clientProgramId)
      : Promise.resolve({ data: null }),

    // When the URL already names the date, the completion check can join
    // this round too.
    scheduledDate ? completionFor(scheduledDate) : Promise.resolve(null),

    // A bought program closes when it runs out, saved links included.
    supabase
      .from('client_programs')
      .select('program_id, source, end_date, is_active')
      .eq('client_id', user.id),
  ])

  // "Today" has to be resolved in the CLIENT's timezone, not the server's.
  // Vercel runs in UTC, so an Adelaide client training in the evening is
  // already on the next local date — 21:33 UTC is 07:03 the following day for
  // them. Resolving it as UTC here while the browser resolved it locally is
  // what produced two workout_log rows for one session (Chris, Sept 2026).
  // This single value is handed to BOTH children so they can never disagree.
  const tzProfile = tzResult.data as { timezone?: string | null } | null
  const effectiveDate = scheduledDate || todayInTz(tzProfile?.timezone || 'Australia/Adelaide')

  const completionResult = urlDateCompletionResult ?? (await completionFor(effectiveDate))
  const isCompleted = !!completionResult.data
  const oneRMs: Client1RM[] = oneRMsResult.data || []
  const workout = workoutResult.data
  const finisherWorkouts = finishersResult.data

  if (!workout) {
    console.error('404 - Workout not found for ID:', workoutId, 'User:', user.id)
    notFound()
  }

  if (programEnded((myProgramsResult.data || []).filter((p) => p.program_id === workout.program_id))) {
    redirect('/programs')
  }

  // Personal bests, from the sets fetched in the parallel round above.
  let personalBests: { exercise_name: string; weight_kg: number; reps: number }[] = []

  const allSetLogs = (pbSetsResult.data || []) as unknown as Array<{
    weight_kg: number | null
    reps_completed: number | null
    exercise_name: string | null
    swapped_exercise_name: string | null
    workout_exercises: { exercise_name: string | null } | null
  }>
  if (allSetLogs.length > 0) {
    const personalBestsMap = new Map<string, { weight_kg: number; reps: number; estimated1RM: number }>()

    allSetLogs.forEach(log => {
      // Name priority (cascade fix 2026-08-26): swapped > save-time
      // snapshot > live template lookup. Tombstoned rows (exercise_id
      // nulled by trainer program edits) still contribute to PBs via
      // the snapshot. This also fixes the audit finding where a swapped
      // exercise's PR was bucketed under the ORIGINAL slot name.
      const exerciseName =
        log.swapped_exercise_name ||
        log.exercise_name ||
        log.workout_exercises?.exercise_name
      if (!exerciseName || !log.weight_kg || !log.reps_completed) return
      
      // Shared estimator so the in-workout PR badge matches /progress +
      // /1rm-tracking exactly (audit fix 2026-08-26 — this was the third
      // call site still inlining the raw formula).
      const estimated1RM = estimateOneRm(log.weight_kg, log.reps_completed)
      const key = exerciseName.toLowerCase()
      
      const existing = personalBestsMap.get(key)
      if (!existing || estimated1RM > existing.estimated1RM) {
        personalBestsMap.set(key, { weight_kg: log.weight_kg, reps: log.reps_completed, estimated1RM })
      }
    })
    
    personalBests = Array.from(personalBestsMap.entries()).map(([name, data]) => ({
      exercise_name: name,
      weight_kg: data.weight_kg,
      reps: data.reps
    }))
  }

  // Process custom sets
  const customSets: Record<string, ExerciseSet[]> = {}
  if (customSetsResult.data) {
    customSetsResult.data.forEach((set: any) => {
      const key = set.workout_exercise_id
      if (!customSets[key]) customSets[key] = []
      customSets[key].push({
        set_number: set.set_number,
        reps: set.reps,
        intensity_type: set.intensity_type,
        intensity_value: set.intensity_value,
        rest_bracket: set.rest_bracket,
        weight_type: set.weight_type,
        notes: set.notes,
        is_custom: true
      })
    })
  }

  // Process exercises
  const exercises: WorkoutExercise[] = ((workout.workout_exercises as unknown) as WorkoutExercise[] || [])
    .sort((a, b) => a.order_index - b.order_index)
    .map(exercise => {
      const exerciseCustomSets = customSets[exercise.id]
      const joinedExercise = (exercise as any).exercises
      const exerciseName = joinedExercise?.name || exercise.exercise_name
      
      let sets: ExerciseSet[]
      if (exerciseCustomSets && exerciseCustomSets.length > 0) {
        sets = exerciseCustomSets.sort((a, b) => a.set_number - b.set_number)
      } else {
        sets = ((exercise as unknown as { exercise_sets: ExerciseSet[] }).exercise_sets || [])
          .sort((a: ExerciseSet, b: ExerciseSet) => a.set_number - b.set_number)
          .map((s: ExerciseSet) => ({
            ...s,
            rest_bracket: s.rest_bracket || `${s.rest_seconds || 90}`,
            is_custom: false
          }))
      }
      
      return {
        ...exercise,
        exercise_name: exerciseName,
        sets,
        tutorial_url: joinedExercise?.tutorial_url || exercise.tutorial_url,
        tutorial_steps: joinedExercise?.tutorial_steps || exercise.tutorial_steps
      }
    })

  // Process finishers
  interface Finisher {
    id: string
    name: string
    category: string
    isEmom: boolean
    emomInterval: number | null
    isSuperset: boolean
    exercises: WorkoutExercise[]
  }

  const finishers: Finisher[] = (finisherWorkouts || []).map(finisher => {
    const finisherExercises: WorkoutExercise[] = ((finisher.workout_exercises as unknown) as WorkoutExercise[] || [])
      .sort((a, b) => a.order_index - b.order_index)
      .map(exercise => {
        const joinedExercise = (exercise as any).exercises
        const exerciseName = joinedExercise?.name || exercise.exercise_name
        const sets = ((exercise as unknown as { exercise_sets: ExerciseSet[] }).exercise_sets || [])
          .sort((a: ExerciseSet, b: ExerciseSet) => a.set_number - b.set_number)
          .map((s: ExerciseSet) => ({
            ...s,
            rest_bracket: s.rest_bracket || `${s.rest_seconds || 90}`,
            is_custom: false
          }))
        
        return {
          ...exercise,
          exercise_name: exerciseName,
          sets,
          tutorial_url: joinedExercise?.tutorial_url,
          tutorial_steps: joinedExercise?.tutorial_steps
        }
      })

    return {
      id: finisher.id,
      name: finisher.name,
      category: finisher.category || 'strength',
      isEmom: finisher.is_emom || false,
      emomInterval: finisher.emom_interval,
      isSuperset: finisher.is_superset || false,
      exercises: finisherExercises
    }
  })

  const programData = workout.programs as { id: string; name: string; emoji?: string }[] | { id: string; name: string; emoji?: string } | null
  const program = Array.isArray(programData) ? programData[0] : programData

  const dayName = workout.day_of_week !== null && workout.day_of_week !== undefined
    ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][workout.day_of_week]
    : null
  const isRestDay = exercises.length === 0 && !!workout.notes
  const headerSubtitle = [dayName, program?.name, isRestDay ? 'Rest day' : null].filter(Boolean).join(', ')
  const emomLabel = workout.is_emom
    ? `EMOM${workout.emom_interval ? ` ${workout.emom_interval >= 60 ? `${workout.emom_interval / 60} min` : `${workout.emom_interval}s`}` : ''}`
    : null

  return (
    <div className="min-h-screen pb-nav">
      <WorkoutProgressProvider>
        <WorkoutHeader
          totalExercises={exercises.length}
          title={workout.name}
          subtitle={headerSubtitle || null}
          emomLabel={emomLabel}
        />

        <main className="px-4 pt-5 pb-6">
          {/* Always show workout notes/instructions if they exist */}
          {workout.notes && (
            <div className="bg-white/[0.075] rounded-3xl p-5 mb-5">
              <h2 className="text-[17px] font-semibold text-white">Instructions</h2>
              <div className="text-zinc-300 text-[15px] whitespace-pre-wrap leading-relaxed mt-2">
                {workout.notes}
              </div>
            </div>
          )}

          {exercises.length > 0 ? (
            <SessionReveal>
              <WorkoutClient
                workoutId={workoutId}
                exercises={exercises}
                oneRMs={oneRMs}
                personalBests={personalBests}
                clientProgramId={clientProgramId}
                scheduledDate={effectiveDate}
                finishers={finishers}
              />
            </SessionReveal>
          ) : !workout.notes ? (
            /* Only show "No exercises yet" if there are also no notes */
            <div className="bg-white/[0.075] rounded-3xl p-8 text-center">
              <h3 className="text-[17px] font-semibold text-white mb-1.5">No exercises yet</h3>
              <p className="text-zinc-400 text-[15px]">
                Your coach will add exercises to this workout soon.
              </p>
            </div>
          ) : null}

          {exercises.length > 0 && <div id="workout-end-sentinel" className="h-1" />}
        </main>

        {exercises.length > 0 ? (
          // Waits with the list, so it doesn't sit under closed cards and
          // then get pushed down when the current one opens.
          <SessionReveal>
            <CompleteWorkoutButton
              workoutId={workoutId}
              clientProgramId={clientProgramId}
              scheduledDate={effectiveDate}
              isCompleted={isCompleted}
            />
          </SessionReveal>
        ) : workout.notes ? (
          <CompleteWorkoutButton
            workoutId={workoutId}
            clientProgramId={clientProgramId}
            scheduledDate={effectiveDate}
            isCompleted={isCompleted}
          />
        ) : null}
      </WorkoutProgressProvider>

      <BottomNav />
    </div>
  )
}
