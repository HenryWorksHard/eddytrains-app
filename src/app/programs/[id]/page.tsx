import { getVerifiedUser } from '@/app/lib/auth-claims'
import { createClient } from '../../lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import BottomNav from '../../components/BottomNav'
import Link from 'next/link'
import { ChevronLeft, Layers } from 'lucide-react'
import { entitlementOrFilter } from '@/app/lib/entitlements'

// Force dynamic rendering - no caching
export const dynamic = 'force-dynamic'

interface ExerciseSet {
  id: string
  set_number: number
  reps: string
  intensity_type: string
  intensity_value: string
  rest_bracket?: string
  weight_type?: string
}

interface WorkoutExercise {
  id: string
  exercise_name: string
  order_index: number
  notes?: string
  superset_group?: string
  exercise_sets?: ExerciseSet[]
}

// Group exercises by superset
function groupExercises(exercises: WorkoutExercise[]) {
  const groups: { type: 'single' | 'superset'; exercises: WorkoutExercise[]; supersetGroup?: string }[] = []
  const processedSupersets = new Set<string>()

  const sortedExercises = [...exercises].sort((a, b) => a.order_index - b.order_index)

  sortedExercises.forEach(exercise => {
    if (exercise.superset_group) {
      if (!processedSupersets.has(exercise.superset_group)) {
        processedSupersets.add(exercise.superset_group)
        const supersetExercises = sortedExercises.filter(ex => ex.superset_group === exercise.superset_group)
        groups.push({ type: 'superset', exercises: supersetExercises, supersetGroup: exercise.superset_group })
      }
    } else {
      groups.push({ type: 'single', exercises: [exercise] })
    }
  })

  return groups
}

export default async function ProgramDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  
  const user = await getVerifiedUser(supabase)
  
  if (!user) {
    redirect('/login')
  }

  // Check user has access to this program via client_programs
  const { data: clientProgram } = await supabase
    .from('client_programs')
    .select(`
      *,
      programs (
        id,
        name,
        description,
        category,
        difficulty,
        duration_weeks
      )
    `)
    .eq('client_id', user.id)
    .eq('program_id', id)
    .eq('is_active', true)
    .or(entitlementOrFilter())
    // Assigned by the coach and bought as well is two rows. Either opens it.
    .order('start_date', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!clientProgram) {
    notFound()
  }

  const program = clientProgram.programs as {
    id: string
    name: string
    description?: string
    category?: string
    difficulty?: string
    duration_weeks?: number
  }

  // Get workouts for this program with exercises
  const { data: workouts } = await supabase
    .from('program_workouts')
    .select(`
      id,
      name,
      day_of_week,
      order_index,
      notes,
      workout_exercises (
        id,
        exercise_name,
        order_index,
        notes,
        superset_group,
        exercise_sets (
          id,
          set_number,
          reps,
          intensity_type,
          intensity_value,
          rest_bracket,
          weight_type
        )
      )
    `)
    .eq('program_id', id)
    .order('order_index')

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

  const renderExercise = (exercise: WorkoutExercise) => (
    <div key={exercise.id} className="px-5 py-4">
      <h3 className="text-[15px] font-semibold text-white break-words">
        {exercise.exercise_name}
      </h3>
      {exercise.notes && (
        <p className="text-zinc-400 text-sm mt-1.5 italic">{exercise.notes}</p>
      )}
      
      {/* Sets */}
      {exercise.exercise_sets && exercise.exercise_sets.length > 0 && (
        <div className="mt-3 space-y-2">
          {exercise.exercise_sets
            .sort((a, b) => a.set_number - b.set_number)
            .map((set) => (
            <div key={set.id} className="flex items-center gap-3 text-sm">
              <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-[13px] text-zinc-400 tabular-nums shrink-0">
                {set.set_number}
              </span>
              <span className="text-white">{set.reps} reps</span>
              <span className="text-zinc-500">
                {set.intensity_type === 'percentage' ? `${set.intensity_value}%` : 
                 set.intensity_type === 'rir' ? `${set.intensity_value} RIR` :
                 set.intensity_type === 'rpe' ? `RPE ${set.intensity_value}` : 
                 set.intensity_type === 'time' ? `${set.intensity_value}s` :
                 set.intensity_type === 'failure' ? 'To failure' :
                 set.intensity_value}
              </span>
              {set.rest_bracket && (
                <span className="text-zinc-500 text-[13px]">{set.rest_bracket}s rest</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div className="min-h-screen pb-nav">
      {/* Header: round back button, then the title. No bar behind it. */}
      <header className="px-4 pt-2">
        <div className="h-10 flex items-center">
          <Link
            href="/programs"
            aria-label="Back"
            className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-400 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>
        </div>
        <div className="px-1 pt-2">
          <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight break-words">{program?.name || 'Program'}</h1>
          {program?.description && (
            <p className="text-zinc-400 mt-2 text-[15px]">{program.description}</p>
          )}
          <div className="flex flex-wrap gap-2 mt-3">
            {program?.category && (
              <span className="h-7 px-3 inline-flex items-center rounded-full bg-white/10 text-zinc-300 text-[13px] capitalize">
                {program.category}
              </span>
            )}
            {program?.difficulty && (
              <span className="h-7 px-3 inline-flex items-center rounded-full bg-white/10 text-zinc-300 text-[13px] capitalize">
                {program.difficulty}
              </span>
            )}
            {program?.duration_weeks && (
              <span className="h-7 px-3 inline-flex items-center rounded-full bg-white/10 text-zinc-300 text-[13px]">
                {program.duration_weeks} weeks
              </span>
            )}
          </div>
          {clientProgram.phase_name && (
            <p className="mt-3 text-yellow-400 text-sm font-medium">{clientProgram.phase_name}</p>
          )}
        </div>
      </header>

      <main className="px-4 pt-6 pb-4 space-y-4">
        {/* Workouts */}
        {workouts && workouts.length > 0 ? (
          workouts.map((workout) => {
            const exerciseGroups = groupExercises(workout.workout_exercises as WorkoutExercise[] || [])
            
            return (
              <div key={workout.id} className="rounded-3xl bg-white/[0.075] overflow-hidden">
                {/* Workout header */}
                <div className="px-5 pt-5 pb-4 border-b border-white/10">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-[17px] font-semibold text-white break-words min-w-0">{workout.name}</h2>
                    {workout.day_of_week !== null && (
                      <span className="text-zinc-400 text-sm shrink-0">
                        {dayNames[workout.day_of_week]}
                      </span>
                    )}
                  </div>
                  {workout.notes && (
                    <div className="mt-3 px-4 py-3 bg-white/10 rounded-2xl">
                      <p className="text-zinc-300 text-sm">{workout.notes}</p>
                    </div>
                  )}
                </div>

                {/* Exercises, grouped by superset */}
                <div className="divide-y divide-white/10">
                  {exerciseGroups.map((group) => {
                    if (group.type === 'superset') {
                      return (
                        <div key={group.supersetGroup}>
                          {/* Superset header */}
                          <div className="px-5 pt-4 -mb-2 flex items-center gap-2">
                            <Layers className="w-4 h-4 text-yellow-400" />
                            <span className="text-[13.5px] font-medium text-yellow-400">
                              Superset
                            </span>
                          </div>
                          
                          {/* Superset exercises */}
                          <div className="divide-y divide-white/10">
                            {group.exercises.map((exercise) => renderExercise(exercise))}
                          </div>
                        </div>
                      )
                    } else {
                      return renderExercise(group.exercises[0])
                    }
                  })}
                </div>
              </div>
            )
          })
        ) : (
          <div className="rounded-3xl bg-white/[0.075] p-6 text-center">
            <p className="text-zinc-400">No workouts in this program yet.</p>
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  )
}
