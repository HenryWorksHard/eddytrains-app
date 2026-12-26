'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { mutate } from 'swr'
import { ChevronLeft, ChevronRight, Calendar, Check, CircleCheck, Moon, Pencil } from 'lucide-react'
import { createClient } from '../lib/supabase/client'
import ExerciseLogger from './ExerciseLogger'
import FloatingMenu from '../components/FloatingMenu'
import BottomNav from '../components/BottomNav'
import { longDay } from '../lib/dateUtils'

interface ExerciseSet {
  setNumber: number
  reps: string
  intensityType: string
  intensityValue: string
}

interface Exercise {
  id: string
  name: string
  orderIndex: number
  notes?: string
  supersetGroup?: string
  sets: ExerciseSet[]
  exercise_uuid?: string  // Global exercise ID for cross-workout tracking
}

interface WorkoutSchedule {
  workoutId: string
  workoutName: string
  programName: string
  programCategory: string
  clientProgramId: string
  exercises: Exercise[]
}

interface LogClientProps {
  scheduleByDay: Record<number, WorkoutSchedule[]>
  /** A bought program whose week one is still to come. */
  starting?: { name: string; start_date: string } | null
  // 'screen-in' when the log arrived after a loading state (useFadeInOnLoad).
  fadeIn?: string
}

// Format date as YYYY-MM-DD
function formatDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// Format date for display
function formatDisplayDate(date: Date): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const compareDate = new Date(date)
  compareDate.setHours(0, 0, 0, 0)
  
  const diffDays = Math.round((compareDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  
  if (diffDays === 0) return 'Today'
  if (diffDays === -1) return 'Yesterday'
  if (diffDays === 1) return 'Tomorrow'
  
  return date.toLocaleDateString(undefined, { 
    weekday: 'short', 
    month: 'short', 
    day: 'numeric' 
  })
}

// Get day name
function getDayName(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'long' })
}

export default function LogClient({ scheduleByDay, starting, fadeIn }: LogClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()
  
  // Initialize date from URL param or default to today
  const getInitialDate = () => {
    const dateParam = searchParams.get('date')
    if (dateParam) {
      const parsed = new Date(dateParam + 'T12:00:00')
      if (!isNaN(parsed.getTime())) {
        return parsed
      }
    }
    return new Date()
  }
  
  const [selectedDate, setSelectedDate] = useState(getInitialDate)
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [completedWorkouts, setCompletedWorkouts] = useState<Record<string, boolean>>({})
  const [workoutLogIds, setWorkoutLogIds] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [workoutsWithChanges, setWorkoutsWithChanges] = useState<Record<string, boolean>>({})
  // Previous week's logs for each workout+exercise: { workoutId: { exerciseId: [{setNumber, weight, reps}] } }
  const [previousLogs, setPreviousLogs] = useState<Record<string, Record<string, {setNumber: number; weight: number | null; reps: number | null}[]>>>({})
  // Historical workouts loaded from workout_logs for past dates
  const [historicalWorkouts, setHistoricalWorkouts] = useState<WorkoutSchedule[] | null>(null)
  const [loadingHistory, setLoadingHistory] = useState(false)
  // Track which exercises have all sets logged: { workoutId: { exerciseId: true/false } }
  const [exerciseCompletionStatus, setExerciseCompletionStatus] = useState<Record<string, Record<string, boolean>>>({})
  // The one set open for editing on the whole page, if any.
  const [editingSet, setEditingSet] = useState<{ workoutId: string; exerciseId: string; setNumber: number } | null>(null)
  // Saves the open set's typed values; set by the ExerciseLogger that has it.
  const flushOpenSet = useRef<(() => Promise<void>) | null>(null)
  const flushEdits = async () => {
    const flush = flushOpenSet.current
    if (flush) await flush()
  }

  // Each exercise row reports "all sets logged" from an effect that reruns
  // whenever this callback changes. It used to be an inline function, new on
  // every render, and each report stored a fresh object, so every render
  // re-ran every row's effect and rendered the page again. One stable
  // handler per workout, and an unchanged value keeps the same state.
  const allSetsLoggedHandlers = useRef(new Map<string, (exerciseId: string, allLogged: boolean) => void>())
  const allSetsLoggedHandlerFor = useCallback((workoutId: string) => {
    let handler = allSetsLoggedHandlers.current.get(workoutId)
    if (!handler) {
      handler = (exerciseId: string, allLogged: boolean) => {
        setExerciseCompletionStatus(prev => {
          if (prev[workoutId]?.[exerciseId] === allLogged) return prev
          return {
            ...prev,
            [workoutId]: {
              ...prev[workoutId],
              [exerciseId]: allLogged
            }
          }
        })
      }
      allSetsLoggedHandlers.current.set(workoutId, handler)
    }
    return handler
  }, [])
  
  // Check if selected date is today
  const isToday = formatDate(selectedDate) === formatDate(new Date())
  
  const containerRef = useRef<HTMLDivElement>(null)

  // Get workouts for selected date
  const dayOfWeek = selectedDate.getDay()
  const dateStr = formatDate(selectedDate)
  
  // For today: use current schedule. For past dates: use historical data if available
  const workouts = historicalWorkouts ?? scheduleByDay[dayOfWeek] ?? []

  // Fetch completion status and existing logs for selected date
  useEffect(() => {
    const loadData = async () => {
      let activeWorkouts: WorkoutSchedule[] | null = null
      
      // For past dates, load historical workout data FIRST
      if (!isToday) {
        activeWorkouts = await loadHistoricalWorkouts()
      } else {
        setHistoricalWorkouts(null)
        activeWorkouts = scheduleByDay[dayOfWeek] || []
      }
      
      // Pass the active workouts to fetchCompletionStatus so it uses correct IDs
      await fetchCompletionStatus(activeWorkouts)
    }
    loadData()
  }, [dateStr, isToday])
  
  // Load historical workout data from workout_logs for past dates
  const loadHistoricalWorkouts = async (): Promise<WorkoutSchedule[] | null> => {
    setLoadingHistory(true)
    const user = await getVerifiedUser(supabase)
    if (!user) {
      setLoadingHistory(false)
      return null
    }

    // Get workout_logs for this specific date with workout details
    const { data: logs, error } = await supabase
      .from('workout_logs')
      .select(`
        id,
        workout_id,
        program_workouts:workout_id (
          id,
          name,
          programs:program_id (
            name,
            category
          ),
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
              intensity_value
            )
          )
        )
      `)
      .eq('client_id', user.id)
      .eq('scheduled_date', dateStr)

    if (error) {
      console.error('[loadHistoricalWorkouts] Error:', error)
      setHistoricalWorkouts(null)
      setLoadingHistory(false)
      return null
    }

    if (!logs || logs.length === 0) {
      // No historical logs for this date - show empty (NOT current schedule)
      setHistoricalWorkouts([])  // Empty array, not null
      setLoadingHistory(false)
      return []
    }

    // Transform to WorkoutSchedule format
    const historical: WorkoutSchedule[] = []
    const seenWorkoutIds = new Set<string>()
    
    for (const log of logs) {
      // Skip duplicates (multiple logs for same workout on same day)
      if (seenWorkoutIds.has(log.workout_id)) continue
      seenWorkoutIds.add(log.workout_id)
      
      const workout = log.program_workouts as any
      if (!workout) continue
      
      const program = workout.programs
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

      historical.push({
        workoutId: workout.id,
        workoutName: workout.name,
        programName: program?.name || 'Unknown Program',
        programCategory: program?.category || 'strength',
        clientProgramId: '', // Not needed for historical view
        exercises
      })
    }

    setHistoricalWorkouts(historical.length > 0 ? historical : null)
    setLoadingHistory(false)
    
    // Return the historical workouts so caller can use them immediately
    // (state updates are async, so we can't rely on `workouts` being updated yet)
    return historical.length > 0 ? historical : null
  }

  const fetchCompletionStatus = async (activeWorkouts?: WorkoutSchedule[] | null) => {
    const user = await getVerifiedUser(supabase)
    if (!user) return

    // Check completions
    const { data: completions } = await supabase
      .from('workout_completions')
      .select('workout_id')
      .eq('client_id', user.id)
      .eq('scheduled_date', dateStr)

    const completed: Record<string, boolean> = {}
    completions?.forEach(c => {
      completed[c.workout_id] = true
    })
    setCompletedWorkouts(completed)

    // Get existing workout_log IDs for this date
    const { data: logs } = await supabase
      .from('workout_logs')
      .select('id, workout_id')
      .eq('client_id', user.id)
      .eq('scheduled_date', dateStr)

    const logIds: Record<string, string> = {}
    logs?.forEach(l => {
      logIds[l.workout_id] = l.id
    })
    setWorkoutLogIds(logIds)
    
    // Fetch previous week's logs for reference
    // Use activeWorkouts if provided (for correct workout IDs when viewing past dates)
    await fetchPreviousLogs(user.id, activeWorkouts)
  }
  
  // Fetch previous logs for each workout (from the week BEFORE the selected date)
  const fetchPreviousLogs = async (userId: string, activeWorkouts?: WorkoutSchedule[] | null) => {
    // Use passed workouts if available (handles async state timing issues)
    const workoutsToUse = activeWorkouts ?? workouts
    const workoutIds = workoutsToUse.map(w => w.workoutId)
    if (workoutIds.length === 0) return
    
    // Find the most recent workout_log for each workout_id BEFORE the selected date
    // This means: if viewing March 14, look for logs before March 14 (e.g. March 7)
    const { data: prevLogs } = await supabase
      .from('workout_logs')
      .select('id, workout_id, scheduled_date')
      .eq('client_id', userId)
      .in('workout_id', workoutIds)
      .lt('scheduled_date', dateStr) // Before selected date
      .order('scheduled_date', { ascending: false })
    
    if (!prevLogs || prevLogs.length === 0) {
      setPreviousLogs({})
      return
    }
    
    // Get most recent log per workout
    const mostRecentPerWorkout = new Map<string, string>()
    prevLogs.forEach(log => {
      if (!mostRecentPerWorkout.has(log.workout_id)) {
        mostRecentPerWorkout.set(log.workout_id, log.id)
      }
    })
    
    // Fetch set_logs for these workout_logs
    const workoutLogIds = Array.from(mostRecentPerWorkout.values())
    const { data: setLogs } = await supabase
      .from('set_logs')
      .select('workout_log_id, exercise_id, set_number, weight_kg, reps_completed')
      .in('workout_log_id', workoutLogIds)
    
    if (!setLogs) {
      setPreviousLogs({})
      return
    }
    
    // Build the structure: { workoutId: { exerciseId: [logs] } }
    const logsByWorkoutAndExercise: Record<string, Record<string, {setNumber: number; weight: number | null; reps: number | null}[]>> = {}
    
    // First, map workout_log_id back to workout_id
    const logIdToWorkoutId = new Map<string, string>()
    mostRecentPerWorkout.forEach((logId, workoutId) => {
      logIdToWorkoutId.set(logId, workoutId)
    })
    
    setLogs.forEach(log => {
      const workoutId = logIdToWorkoutId.get(log.workout_log_id)
      if (!workoutId) return
      
      if (!logsByWorkoutAndExercise[workoutId]) {
        logsByWorkoutAndExercise[workoutId] = {}
      }
      if (!logsByWorkoutAndExercise[workoutId][log.exercise_id]) {
        logsByWorkoutAndExercise[workoutId][log.exercise_id] = []
      }
      
      logsByWorkoutAndExercise[workoutId][log.exercise_id].push({
        setNumber: log.set_number,
        weight: log.weight_kg,
        reps: log.reps_completed
      })
    })
    
    setPreviousLogs(logsByWorkoutAndExercise)
  }

  // Navigation - update URL when date changes
  const navigateToDate = async (date: Date) => {
    // Save a set that's open with typed values to the date it was typed on.
    await flushEdits()
    setSelectedDate(date)
    setWorkoutsWithChanges({}) // Reset changes when navigating to new date
    setWorkoutLogIds({}) // Reset log IDs to force fresh fetch
    setCompletedWorkouts({}) // Reset completions
    setHistoricalWorkouts(null) // Reset historical data to trigger fresh load
    setPreviousLogs({}) // Reset previous logs
    setEditingSet(null) // Close any set being edited
    const dateStr = formatDate(date)
    router.replace(`/log?date=${dateStr}`, { scroll: false })
  }

  const goToPreviousDay = () => {
    const prev = new Date(selectedDate)
    prev.setDate(prev.getDate() - 1)
    navigateToDate(prev)
  }

  const goToNextDay = () => {
    const next = new Date(selectedDate)
    next.setDate(next.getDate() + 1)
    navigateToDate(next)
  }

  const goToToday = () => {
    navigateToDate(new Date())
  }

  // Auto-complete workout when all exercises have all sets logged
  useEffect(() => {
    for (const workout of workouts) {
      // Skip if already completed
      if (completedWorkouts[workout.workoutId]) continue
      
      // Check if all exercises in this workout are fully logged
      const exerciseStatuses = exerciseCompletionStatus[workout.workoutId]
      if (!exerciseStatuses) continue
      
      const allExercisesComplete = workout.exercises.length > 0 && 
        workout.exercises.every(ex => exerciseStatuses[ex.id] === true)
      
      if (allExercisesComplete) {
        console.log('[Auto-complete] All sets logged for workout:', workout.workoutId)
        completeWorkout(workout.workoutId, workout.clientProgramId)
      }
    }
  }, [exerciseCompletionStatus, workouts, completedWorkouts])

  // Complete workout
  const completeWorkout = async (workoutId: string, clientProgramId: string) => {
    setSaving(true)
    await flushEdits()
    const user = await getVerifiedUser(supabase)
    if (!user) {
      setSaving(false)
      return
    }

    try {
      // Create completion record
      await supabase
        .from('workout_completions')
        .upsert({
          client_id: user.id,
          workout_id: workoutId,
          client_program_id: clientProgramId,
          scheduled_date: dateStr,
          completed_at: new Date().toISOString()
        }, {
          onConflict: 'client_id,workout_id,scheduled_date'
        })

      setCompletedWorkouts(prev => ({ ...prev, [workoutId]: true }))
      // Home and the Workout tab (loaded ahead) still show it as not done:
      // drop them, the same as finishing from the workout screen.
      mutate((key) => typeof key === 'string' && (key.startsWith('/api/dashboard') || key.startsWith('/api/adherence')))
      router.refresh()
    } catch (err) {
      console.error('Failed to complete workout:', err)
    }
    
    setSaving(false)
  }

  // Get or create workout log for saving sets - accepts scheduledDate explicitly to avoid stale closures
  const getOrCreateWorkoutLog = useCallback(async (workoutId: string, scheduledDate: string): Promise<string | null> => {
    // Check if we already have one cached
    if (workoutLogIds[workoutId]) {
      return workoutLogIds[workoutId]
    }

    const user = await getVerifiedUser(supabase)
    if (!user) return null

    // ALWAYS check for existing first to prevent duplicates
    const { data: existing } = await supabase
      .from('workout_logs')
      .select('id')
      .eq('client_id', user.id)
      .eq('workout_id', workoutId)
      .eq('scheduled_date', scheduledDate)
      .maybeSingle()

    if (existing) {
      setWorkoutLogIds(prev => ({ ...prev, [workoutId]: existing.id }))
      return existing.id
    }

    // Only create if none exists
    const { data: newLog, error } = await supabase
      .from('workout_logs')
      .insert({
        client_id: user.id,
        workout_id: workoutId,
        scheduled_date: scheduledDate,
        completed_at: new Date().toISOString()
      })
      .select('id')
      .single()

    if (error) {
      // Race condition - another request might have created it, check again
      const { data: raceCheck } = await supabase
        .from('workout_logs')
        .select('id')
        .eq('client_id', user.id)
        .eq('workout_id', workoutId)
        .eq('scheduled_date', scheduledDate)
        .maybeSingle()
      
      if (raceCheck) {
        setWorkoutLogIds(prev => ({ ...prev, [workoutId]: raceCheck.id }))
        return raceCheck.id
      }
      console.error('Failed to create workout log:', error)
      return null
    }

    setWorkoutLogIds(prev => ({ ...prev, [workoutId]: newLog.id }))
    return newLog.id
  }, [workoutLogIds])

  return (
    <div 
      ref={containerRef}
      className="min-h-screen pb-nav"
    >
      {/* A main section, so the menu button floats top-left (like Home)
          and the tab bar shows. Then the day with round prev/next buttons.
          No bar behind it. */}
      <FloatingMenu />
      <header className={`px-4 pt-2 ${fadeIn ?? ''}`}>
        <div className="h-10" />
        
        {/* Date navigation */}
        <div className="px-1 pt-2 flex items-center justify-between gap-3">
          <button 
            type="button"
            onClick={() => setShowDatePicker(true)}
            className="min-w-0 text-left"
            aria-label="Pick a date"
          >
            <span className="block text-[15px] text-zinc-400">{getDayName(selectedDate)}</span>
            <span className="block text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight truncate">{formatDisplayDate(selectedDate)}</span>
          </button>
          
          <div className="flex gap-2 shrink-0">
            <button 
              type="button"
              onClick={goToPreviousDay}
              aria-label="Previous day"
              className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-300 flex items-center justify-center active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button 
              type="button"
              onClick={goToNextDay}
              aria-label="Next day"
              className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-300 flex items-center justify-center active:scale-95 transition-transform"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
        
        {/* Quick jump to today */}
        {formatDate(selectedDate) !== formatDate(new Date()) && (
          <button
            type="button"
            onClick={goToToday}
            className="mt-1 h-9 px-1 text-sm font-medium text-yellow-400"
          >
            Jump to today
          </button>
        )}
      </header>

      {/* Content */}
      <main className={`px-4 pt-5 pb-nav ${fadeIn ?? ''}`}>
        {loadingHistory ? (
          // Loading historical data
          <div className="flex flex-col items-center justify-center py-16">
            <div className="w-8 h-8 border-2 border-yellow-400 border-t-transparent rounded-full animate-spin mb-4" />
            <p className="text-zinc-500">Loading workout history...</p>
          </div>
        ) : workouts.length === 0 ? (
          // No workouts - either rest day (today) or no logged workout (past)
          <div className="rounded-3xl bg-white/[0.075] p-7 flex flex-col items-center text-center">
            <div className="w-14 h-14 bg-white/10 rounded-full flex items-center justify-center mb-4 text-zinc-400">
              {isToday && !starting ? <Moon className="w-7 h-7" /> : <Calendar className="w-7 h-7" />}
            </div>
            <h2 className="text-[17px] font-semibold text-white mb-1">
              {!isToday ? 'No workout logged' : starting ? `${starting.name} starts ${longDay(starting.start_date)}` : 'Rest day'}
            </h2>
            <p className="text-zinc-400 text-[15px]">
              {isToday && starting
                ? 'Your sessions show up here from then.'
                : isToday
                ? `No workout scheduled for ${getDayName(selectedDate)}`
                : `No workout was logged on ${getDayName(selectedDate)}`
              }
            </p>
            <p className="text-zinc-500 text-sm mt-4">Swipe to view other days</p>
          </div>
        ) : (
          // Workouts for the day
          <div className="space-y-8">
            {workouts.map((workout) => {
              const isCompleted = completedWorkouts[workout.workoutId]
              
              return (
                <section key={workout.workoutId} className="space-y-2">
                  {/* Workout header */}
                  <div className="rounded-3xl bg-white/[0.075] px-5 py-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-[17px] font-semibold text-white leading-snug break-words">
                        {workout.workoutName}
                      </h3>
                      <p className="text-zinc-500 text-[13.5px] mt-0.5">{workout.programName}</p>
                    </div>
                    {isCompleted && (
                      <div className="flex items-center gap-1.5 text-yellow-400 shrink-0">
                        <CircleCheck className="w-5 h-5" />
                        <span className="text-[14px] font-medium">Done</span>
                      </div>
                    )}
                  </div>

                  {/* Exercises */}
                  <div className="space-y-2">
                    {workout.exercises.map((exercise, idx) => (
                      <ExerciseLogger
                        key={exercise.id}
                        exercise={exercise}
                        index={idx}
                        workoutId={workout.workoutId}
                        scheduledDate={dateStr}
                        getOrCreateWorkoutLog={getOrCreateWorkoutLog}
                        existingLogId={workoutLogIds[workout.workoutId]}
                        onDataChange={() => setWorkoutsWithChanges(prev => ({ ...prev, [workout.workoutId]: true }))}
                        onAllSetsLogged={allSetsLoggedHandlerFor(workout.workoutId)}
                        previousLogs={previousLogs[workout.workoutId]?.[exercise.id] || []}
                        editingSetNumber={
                          editingSet && editingSet.workoutId === workout.workoutId && editingSet.exerciseId === exercise.id
                            ? editingSet.setNumber
                            : null
                        }
                        registerFlush={(flush) => {
                          if (flush) flushOpenSet.current = flush
                          else if (editingSet?.exerciseId === exercise.id) flushOpenSet.current = null
                        }}
                        onEditSet={(setNumber) =>
                          setEditingSet(setNumber === null ? null : { workoutId: workout.workoutId, exerciseId: exercise.id, setNumber })
                        }
                      />
                    ))}
                  </div>

                  {/* Complete/Edit button */}
                  {!isCompleted && workout.exercises.length > 0 && (
                    <div className="pt-3">
                      {isToday ? (
                        // Today: Complete Workout button
                        <button
                          onClick={() => completeWorkout(workout.workoutId, workout.clientProgramId)}
                          disabled={saving}
                          className="w-full lg:w-fit lg:px-10 h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
                        >
                          {saving ? (
                            <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <>
                              <Check className="w-5 h-5" strokeWidth={2.6} />
                              Complete workout
                            </>
                          )}
                        </button>
                      ) : (
                        // Other days: Edit Workout button (grey until changes made)
                        <button
                          onClick={() => {
                            // Just mark as "saved" by clearing the changes flag
                            setWorkoutsWithChanges(prev => ({ ...prev, [workout.workoutId]: false }))
                          }}
                          disabled={!workoutsWithChanges[workout.workoutId]}
                          className={`w-full lg:w-fit lg:px-10 h-14 rounded-full font-semibold text-[17px] inline-flex items-center justify-center gap-2 transition-transform ${
                            workoutsWithChanges[workout.workoutId]
                              ? 'bg-yellow-400 text-black active:scale-[0.98]'
                              : 'bg-white/10 text-zinc-400 cursor-not-allowed'
                          }`}
                        >
                          <Pencil className="w-5 h-5" />
                          {workoutsWithChanges[workout.workoutId] ? 'Save changes' : 'Edit workout'}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </main>

      {/* Date Picker Modal */}
      {showDatePicker && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-end lg:items-center justify-center"
          onClick={() => setShowDatePicker(false)}
        >
          <div 
            className="bg-[rgba(24,24,24,0.92)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-3xl lg:rounded-3xl w-full max-w-md px-5 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-center pb-3">
              <div className="w-10 h-1 bg-white/20 rounded-full" />
            </div>
            <h3 className="text-[17px] font-semibold text-white mb-4">Select date</h3>
            <input
              type="date"
              value={formatDate(selectedDate)}
              onChange={(e) => {
                navigateToDate(new Date(e.target.value + 'T12:00:00'))
                setShowDatePicker(false)
              }}
              className="w-full h-12 px-4 bg-white/10 rounded-2xl text-white text-center text-base [color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
            />
            <button
              onClick={() => {
                goToToday()
                setShowDatePicker(false)
              }}
              className="w-full mt-3 h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] active:scale-[0.98] transition-transform"
            >
              Go to today
            </button>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  )
}
