'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createClient } from '../../lib/supabase/client'
import { Check, CircleCheck } from 'lucide-react'
import ExerciseCard from './ExerciseCard'
import SaveIndicator from '../../components/SaveIndicator'
import { formatDateToString } from '../../lib/dateUtils'
import { isExerciseComplete } from './exerciseStatus'
import { useWorkoutProgressSetter } from './WorkoutProgress'

interface ExerciseSet {
  set_number: number
  reps: string
  intensity_type: string
  intensity_value: string
  rest_bracket?: string
  weight_type?: string
  notes?: string
  // Cardio fields
  cardio_type?: string
  cardio_value?: string
  cardio_unit?: string
  heart_rate_zone?: string
  // Hyrox fields
  hyrox_station?: string
  hyrox_distance?: number
  hyrox_unit?: string
  hyrox_target_time?: string
  hyrox_weight_class?: string
}

interface WorkoutExercise {
  id: string
  exercise_name: string
  exercise_uuid?: string  // Links to exercises table for cross-workout history
  order_index: number
  notes?: string
  superset_group?: string
  sets: ExerciseSet[]
  tutorial_url?: string
  tutorial_steps?: string[]
}

interface SetLog {
  exercise_id: string
  set_number: number
  weight_kg: number | null
  reps_completed: number | null
  // Steps-based exercises (e.g. an exercise literally named "steps")
  // record a steps count instead of weight/reps. Persisted to
  // set_logs.steps_completed via migration 20260823_set_logs_steps_completed.
  // Before that migration this field was silently dropped on save.
  steps_completed?: number | null
  swapped_exercise_name?: string | null
  // Per-set skip flag. Distinct from per-exercise skip
  // (workout_exercise_skips, whole exercise). On a per-set skip,
  // weight_kg + reps_completed stay null; is_skipped=true tells the
  // UI to render "Skipped" instead of "not yet logged".
  is_skipped?: boolean
}

// No value and not skipped: what an undone skip or cardio completion leaves.
function isEmptySetLog(log: SetLog): boolean {
  return log.weight_kg == null && log.reps_completed == null && log.steps_completed == null && log.is_skipped !== true
}

interface PreviousSetLog {
  exercise_id: string
  set_number: number
  weight_kg: number
  reps_completed: number
}

interface PersonalBest {
  exercise_name: string
  weight_kg: number
  reps: number
}

// Group exercises by superset
function groupExercises(exercises: WorkoutExercise[]) {
  const groups: { type: 'single' | 'superset'; exercises: WorkoutExercise[]; supersetGroup?: string }[] = []
  const processedSupersets = new Set<string>()

  exercises.forEach(exercise => {
    if (exercise.superset_group) {
      if (!processedSupersets.has(exercise.superset_group)) {
        processedSupersets.add(exercise.superset_group)
        const supersetExercises = exercises.filter(ex => ex.superset_group === exercise.superset_group)
        groups.push({ type: 'superset', exercises: supersetExercises, supersetGroup: exercise.superset_group })
      }
    } else {
      groups.push({ type: 'single', exercises: [exercise] })
    }
  })

  return groups
}

interface SwappedExercise {
  exerciseId: string
  newName: string
  isCustom: boolean
}

interface Finisher {
  id: string
  name: string
  category: string
  isEmom: boolean
  emomInterval: number | null
  isSuperset: boolean
  exercises: WorkoutExercise[]
}

interface WorkoutClientProps {
  workoutId: string
  exercises: WorkoutExercise[]
  oneRMs: { exercise_name: string; weight_kg: number }[]
  personalBests?: PersonalBest[]
  clientProgramId?: string
  scheduledDate?: string
  finishers?: Finisher[]
}

// Helper to match exercise names to 1RMs
function find1RM(exerciseName: string, oneRMs: { exercise_name: string; weight_kg: number }[]): number | null {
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

// Calculate weight from percentage
function calculateWeight(type: string, value: string, oneRM: number | null): number | null {
  if (type !== 'percentage' || !oneRM) return null
  const percentage = parseFloat(value)
  if (isNaN(percentage)) return null
  return Math.round((oneRM * percentage / 100) * 2) / 2 // Round to 0.5kg
}

// Format intensity display
function formatIntensity(type: string, value: string) {
  switch (type) {
    case 'rir': return `${value} RIR`
    case 'rpe': return `RPE ${value}`
    case 'percentage': return `${value}%`
    case 'time': return `${value}s`
    case 'failure': return 'To Failure'
    default: return value
  }
}

export default function WorkoutClient({ workoutId, exercises, oneRMs, personalBests = [], clientProgramId, scheduledDate, finishers = [] }: WorkoutClientProps) {
  const [setLogs, setSetLogs] = useState<Map<string, SetLog>>(new Map())
  const [previousLogs, setPreviousLogs] = useState<Map<string, PreviousSetLog[]>>(new Map())
  const [saving, setSaving] = useState(false)
  // Surface only on hard save failures — keeps the autosave loop silent
  // during normal happy-path saves. See SaveIndicator for rationale.
  const [saveError, setSaveError] = useState(false)
  const [workoutLogId, setWorkoutLogId] = useState<string | null>(null)
  const [swappedExercises, setSwappedExercises] = useState<Map<string, SwappedExercise>>(new Map())
  // Skips for THIS session — keyed by workout_exercises.id (= exercise.id
  // in this component). The card maintains its own optimistic copy after
  // the user confirms a skip; this map is just the initial seed loaded
  // alongside today's set_logs.
  const [skips, setSkips] = useState<Map<string, { reasonCategory: 'injury' | 'equipment' | 'time' | 'other' | null; reasonDetails: string | null }>>(new Map())
  // EMOM round tracking: finisherId -> Set of completed round numbers
  const [emomRoundsCompleted, setEmomRoundsCompleted] = useState<Map<string, Set<number>>>(new Map())
  // True once this session's saved sets, skips and swaps have loaded. Until
  // then we don't know which exercise is current, so none is opened and the
  // header shows a count instead of a position that might jump.
  const [sessionLoaded, setSessionLoaded] = useState(false)
  const supabase = createClient()

  // Toggle EMOM round completion
  const toggleEmomRound = (finisherId: string, roundNumber: number) => {
    setEmomRoundsCompleted(prev => {
      const newMap = new Map(prev)
      const rounds = new Set(newMap.get(finisherId) || [])
      if (rounds.has(roundNumber)) {
        rounds.delete(roundNumber)
      } else {
        rounds.add(roundNumber)
      }
      newMap.set(finisherId, rounds)
      return newMap
    })
  }

  // Get number of rounds for EMOM (from first exercise's sets count)
  const getEmomRounds = (finisher: Finisher): number => {
    if (finisher.exercises.length === 0) return 5
    return finisher.exercises[0]?.sets?.length || 5
  }

  // Format cardio target for display
  const formatCardioTarget = (set: any): string => {
    if (set.cardio_value && set.cardio_unit) {
      return `${set.cardio_value} ${set.cardio_unit}`
    }
    if (set.cardio_type === 'duration') {
      return `${set.cardio_value || '?'} ${set.cardio_unit || 'min'}`
    }
    return set.reps || '?'
  }

  // Load previous logs AND this session's saved data (if any).
  // Depends on both workoutId and scheduledDate so navigating between
  // dates for the same workout reloads the correct session.
  useEffect(() => {
    loadTodaySession()
    loadPreviousLogs()
  }, [workoutId, scheduledDate])

  // Load existing session for today (resume partial workout)
  const loadTodaySession = async () => {
    try {
      const user = await getVerifiedUser(supabase)
      if (!user) return

      // Today's session in ONE round trip: the workout_log with its sets,
      // skips and swaps embedded (each of those tables has exactly one
      // foreign key to workout_logs). This used to be four calls one after
      // another from the phone, and the screen waited on all four before it
      // could open the current exercise, so it visibly jumped half a second
      // after arriving. Same rows, same RLS, just fetched together.
      const sessionDate = scheduledDate || formatDateToString(new Date())
      const logFor = (cols: string) =>
        supabase
          .from('workout_logs')
          .select(cols)
          .eq('client_id', user.id)
          .eq('workout_id', workoutId)
          .eq('scheduled_date', sessionDate)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      const SET_COLS = 'exercise_id, set_number, weight_kg, reps_completed, steps_completed, swapped_exercise_name, is_skipped'
      const SKIP_COLS = 'workout_exercise_id, reason_category, reason_details'
      const SWAP_COLS = 'workout_exercise_id, substituted_exercise_name, is_custom'
      type SessionRow = {
        id: string
        set_logs: { exercise_id: string; set_number: number; weight_kg: number | null; reps_completed: number | null; steps_completed: number | null; swapped_exercise_name: string | null; is_skipped: boolean | null }[] | null
        workout_exercise_skips: { workout_exercise_id: string; reason_category: string | null; reason_details: string | null }[] | null
        workout_exercise_swaps: { workout_exercise_id: string; substituted_exercise_name: string; is_custom: boolean | null }[] | null
      }

      const embedded = await logFor(
        `id, set_logs(${SET_COLS}), workout_exercise_skips(${SKIP_COLS}), workout_exercise_swaps(${SWAP_COLS})`,
      )
      let todayLog = (embedded.data as unknown as SessionRow | null) ?? null

      if (embedded.error) {
        // Never lose a restore to the combined query: fall back to separate
        // calls (in parallel) if it is ever rejected.
        console.error('[loadTodaySession] combined load failed, loading separately:', embedded.error.message)
        const { data: idData } = await logFor('id')
        const idRow = idData as unknown as { id: string } | null
        if (idRow) {
          const [setsRes, skipsRes, swapsRes] = await Promise.all([
            supabase.from('set_logs').select(SET_COLS).eq('workout_log_id', idRow.id),
            supabase.from('workout_exercise_skips').select(SKIP_COLS).eq('workout_log_id', idRow.id),
            supabase.from('workout_exercise_swaps').select(SWAP_COLS).eq('workout_log_id', idRow.id),
          ])
          todayLog = {
            id: idRow.id,
            set_logs: setsRes.data as SessionRow['set_logs'],
            workout_exercise_skips: skipsRes.data as SessionRow['workout_exercise_skips'],
            workout_exercise_swaps: swapsRes.data as SessionRow['workout_exercise_swaps'],
          }
        }
      }

      if (todayLog) {
        console.log('[loadTodaySession] Found existing session for today:', todayLog.id)
        setWorkoutLogId(todayLog.id)
        workoutLogIdRef.current = todayLog.id

        // Load today's set_logs into setLogs state (these are CONFIRMED logs).
        // Also pull swapped_exercise_name + is_skipped so per-session swap
        // and per-set skip state survive a page reload.
        const todaySets = todayLog.set_logs

        if (todaySets && todaySets.length > 0) {
          console.log('[loadTodaySession] Restoring', todaySets.length, 'logged sets from today')
          const logMap = new Map<string, SetLog>()
          const swapMap = new Map<string, SwappedExercise>()
          todaySets.forEach(s => {
            const key = `${s.exercise_id}-${s.set_number}`
            logMap.set(key, {
              exercise_id: s.exercise_id,
              set_number: s.set_number,
              weight_kg: s.weight_kg,
              reps_completed: s.reps_completed,
              steps_completed: s.steps_completed ?? null,
              is_skipped: !!s.is_skipped,
              swapped_exercise_name: s.swapped_exercise_name ?? null,
            })
            if (s.swapped_exercise_name && !swapMap.has(s.exercise_id)) {
              // isCustom isn't stored on set_logs — default to false; only the
              // display name matters for restore. Fresh swaps still take the
              // happy path through SwapExerciseModal.
              swapMap.set(s.exercise_id, { exerciseId: s.exercise_id, newName: s.swapped_exercise_name, isCustom: false })
            }
          })
          // These rows are in the database, so an undo on any of them has to
          // be written back (see the save filter).
          logMap.forEach((_, key) => persistedKeysRef.current.add(key))
          // Merge, don't replace: a set logged on this screen before the
          // restore landed must survive it, so entries made this session win.
          // The exception is an empty entry (an undo with nothing left in
          // it), which must not wipe values that were saved earlier.
          const mergeRestored = (current: Map<string, SetLog>) => {
            const merged = new Map(logMap)
            current.forEach((entry, key) => {
              if (logMap.has(key) && isEmptySetLog(entry)) return
              merged.set(key, entry)
            })
            return merged
          }
          setSetLogs(prev => mergeRestored(prev))
          pendingLogsRef.current = mergeRestored(pendingLogsRef.current)
          if (swapMap.size > 0) {
            setSwappedExercises(swapMap)
          }
        }

        // Also load any skipped exercises for this session so the cards
        // render in the skipped state on revisit.
        const skipRows = todayLog.workout_exercise_skips

        if (skipRows && skipRows.length > 0) {
          const m = new Map<string, { reasonCategory: 'injury' | 'equipment' | 'time' | 'other' | null; reasonDetails: string | null }>()
          skipRows.forEach((r) => {
            m.set(r.workout_exercise_id, {
              reasonCategory: (r.reason_category as 'injury' | 'equipment' | 'time' | 'other' | null) ?? null,
              reasonDetails: r.reason_details ?? null,
            })
          })
          setSkips(m)
        }

        // Load per-session swaps. This is the authoritative source — written
        // immediately when the user picks a swap, even if they leave without
        // logging any sets. The set_logs fallback above only covers sessions
        // where at least one set was saved after the swap.
        const swapRows = todayLog.workout_exercise_swaps

        if (swapRows && swapRows.length > 0) {
          setSwappedExercises((prev) => {
            const m = new Map(prev)
            swapRows.forEach((r) => {
              m.set(r.workout_exercise_id, {
                exerciseId: r.workout_exercise_id,
                newName: r.substituted_exercise_name,
                isCustom: !!r.is_custom,
              })
            })
            return m
          })
        }
      }
    } finally {
      setSessionLoaded(true)
    }
  }

  const loadPreviousLogs = async () => {
    const user = await getVerifiedUser(supabase)
    if (!user) return

    console.log('[loadPreviousLogs] Loading for workout:', workoutId)

    // Get the scheduled date to EXCLUDE from previous logs
    const viewingDateStr = scheduledDate || formatDateToString(new Date())
    const viewingDateStart = new Date(viewingDateStr + 'T00:00:00')

    // Swap-aware: load recent set_logs joined to workout_exercises, group
    // by the EFFECTIVE exercise name (swapped_exercise_name if present,
    // else the original program slot's exercise_name). After a swap, the
    // card looks up by the currently-displayed name, so the "Last week"
    // hint reflects the swapped exercise's history — not the original.
    const logsByExerciseName = new Map<string, PreviousSetLog[]>()

    // Cascade fix (2026-08-26): join changed from workout_exercises!inner
    // to a LEFT join + the new exercise_name snapshot column. With the
    // old !inner, any set_log whose template row had been deleted (every
    // weekly program edit!) silently vanished from history — the true
    // root cause of "weights don't carry over to next week". Effective
    // name priority: swapped > snapshot > live template name.
    const { data: prevSetLogs, error } = await supabase
      .from('set_logs')
      .select(`
        set_number,
        weight_kg,
        reps_completed,
        created_at,
        exercise_name,
        swapped_exercise_name,
        workout_exercises(exercise_name)
      `)
      .eq('user_id', user.id)
      .lt('created_at', viewingDateStart.toISOString())
      .not('weight_kg', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000)

    if (error) {
      console.error('[loadPreviousLogs] Query error:', error.message)
      setPreviousLogs(logsByExerciseName)
      return
    }

    console.log('[loadPreviousLogs] Found', prevSetLogs?.length || 0, 'previous logs')

    if (prevSetLogs && prevSetLogs.length > 0) {
      // For each unique effective name, keep the MOST RECENT set per
      // set_number (rows ordered desc by created_at, so first wins).
      const mostRecentByName = new Map<string, Map<number, PreviousSetLog>>()

      for (const log of prevSetLogs as unknown as Array<{
        set_number: number
        weight_kg: number
        reps_completed: number
        exercise_name: string | null
        swapped_exercise_name: string | null
        workout_exercises: { exercise_name: string | null } | null
      }>) {
        const effective = (log.swapped_exercise_name ||
          log.exercise_name ||
          log.workout_exercises?.exercise_name ||
          '').trim().toLowerCase()
        if (!effective) continue

        const setMap = mostRecentByName.get(effective) || new Map<number, PreviousSetLog>()
        if (!setMap.has(log.set_number)) {
          setMap.set(log.set_number, {
            exercise_id: '',
            set_number: log.set_number,
            weight_kg: log.weight_kg,
            reps_completed: log.reps_completed,
          })
        }
        mostRecentByName.set(effective, setMap)
      }

      mostRecentByName.forEach((setMap, name) => {
        const sets = Array.from(setMap.values()).sort((a, b) => a.set_number - b.set_number)
        logsByExerciseName.set(name, sets)
      })
    }

    console.log('[loadPreviousLogs] Loaded previous logs for', logsByExerciseName.size, 'exercise names')
    setPreviousLogs(logsByExerciseName)
  }

  // Handle log updates from exercise cards. Steps-based exercises pass
  // steps via the 5th argument; weight/reps sit as null for those. Audit
  // fix (2026-08-23): previously this signature had no steps param, so
  // ExerciseCard's local steps state was orphaned and never made it into
  // setLogs / the upsert.
  const handleLogUpdate = useCallback((exerciseId: string, setNumber: number, weight: number | null, reps: number | null, steps: number | null = null) => {
    console.log('📝 [handleLogUpdate] Logging set:', { exerciseId, setNumber, weight, reps, steps })
    const key = `${exerciseId}-${setNumber}`
    setSetLogs(prev => {
      const updated = new Map(prev)
      const existing = prev.get(key)
      // Logging a value clears the skip — they're mutually exclusive.
      updated.set(key, {
        exercise_id: exerciseId,
        set_number: setNumber,
        weight_kg: weight,
        reps_completed: reps,
        steps_completed: steps,
        is_skipped: false,
        // The swap in force when this set was logged. Stamped here, not at
        // save time: sets logged before a mid-session swap belong to the
        // original exercise, and re-labelling them moved them out of its
        // history and PBs.
        swapped_exercise_name: swappedExercisesRef.current.get(exerciseId)?.newName ?? null,
      })
      console.log('📝 [handleLogUpdate] Updated setLogs, total entries:', updated.size)
      return updated
    })
  }, [])

  // Per-set skip toggle. weight/reps cleared when skipping. Autosave
  // picks this up because setLogs changed.
  const handleSetSkipToggle = useCallback((exerciseId: string, setNumber: number, skipped: boolean) => {
    const key = `${exerciseId}-${setNumber}`
    setSetLogs(prev => {
      const updated = new Map(prev)
      const existing = prev.get(key)
      updated.set(key, {
        exercise_id: exerciseId,
        set_number: setNumber,
        weight_kg: skipped ? null : (existing?.weight_kg ?? null),
        reps_completed: skipped ? null : (existing?.reps_completed ?? null),
        is_skipped: skipped,
        swapped_exercise_name: existing?.swapped_exercise_name ?? null,
      })
      return updated
    })
  }, [])

  // Handle exercise swap
  const handleExerciseSwap = useCallback((exerciseId: string, newExerciseName: string, isCustom: boolean) => {
    setSwappedExercises(prev => {
      const updated = new Map(prev)
      updated.set(exerciseId, { exerciseId, newName: newExerciseName, isCustom })
      return updated
    })
  }, [])

  // Auto-save with debounce using useEffect to avoid stale closure issues
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const pendingLogsRef = useRef<Map<string, SetLog>>(new Map())
  const isSavingRef = useRef(false)
  // Audit finding (2026-08-23): if saveWorkoutLogs is invoked while
  // another save is in-flight, it early-returns — but the debounce timer
  // that scheduled this call is already consumed. Without a requeue, sets
  // typed during that window are stranded in pendingLogsRef forever. If
  // the user then backgrounds/exits, they're lost. This flag captures
  // "someone asked for another save while I was busy" so the finally
  // block can re-fire once the current save completes.
  const requeueSaveRef = useRef(false)
  // Re-audit fix (2026-08-26): pendingLogsRef is a full mirror of setLogs
  // and is NEVER emptied (it feeds UI restore), so any loop that breaks on
  // pendingLogsRef.size === 0 never terminates. Track genuine dirtiness
  // separately: set true on every real edit, cleared when a save commits
  // the current state. flushPendingSaves loops on THIS, not map size —
  // otherwise every Complete burned the full 5s timeout + dozens of
  // redundant upserts + reported timed_out on 100% of completions.
  const hasUnsavedRef = useRef(false)
  // Keys ("exerciseId-setNumber") of set_logs rows that are, or may be, in
  // the database: restored on load, or sent in an upsert. An empty row is
  // only written for these, so "Undo skip" and cardio "Undo" overwrite the
  // saved skip or completion instead of it coming back on reload, while a
  // set that was never saved still never gets an empty row.
  const persistedKeysRef = useRef<Set<string>>(new Set())
  const workoutLogIdRef = useRef<string | null>(null)
  const swappedExercisesRef = useRef<Map<string, SwappedExercise>>(new Map())
  
  // Keep refs in sync with state
  useEffect(() => {
    pendingLogsRef.current = new Map(setLogs)
  }, [setLogs])
  
  useEffect(() => {
    workoutLogIdRef.current = workoutLogId
  }, [workoutLogId])
  
  useEffect(() => {
    swappedExercisesRef.current = new Map(swappedExercises)
  }, [swappedExercises])

  // Save IMMEDIATELY on each set change (no debounce - critical for phone lock/background)
  // Use a short delay just to batch rapid changes (e.g., user adjusting weight picker)
  useEffect(() => {
    if (setLogs.size === 0) return

    console.log('💾 [Save Trigger] setLogs changed, saving in 500ms...', setLogs.size, 'entries')

    // A real edit landed → mark dirty so flushPendingSaves knows there's
    // genuinely something to persist (re-audit fix 2026-08-26).
    hasUnsavedRef.current = true

    // Clear existing timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }
    
    // Short delay to batch rapid wheel picker changes, but save quickly
    saveTimeoutRef.current = setTimeout(() => {
      console.log('💾 [Save Trigger] Saving now...')
      saveWorkoutLogs()
    }, 500)
    
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
    }
  }, [setLogs])
  
  // CRITICAL: Save when page visibility changes (phone lock, app background, tab switch)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && pendingLogsRef.current.size > 0) {
        console.log('💾 [Visibility] Page hidden, forcing save...')
        // Clear debounce and save immediately
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current)
        }
        saveWorkoutLogs()
      }
    }
    
    // saveWorkoutLogs queues itself behind an in-flight save, so these call it
    // whenever something is unsaved. Skipping while a save was running lost a
    // set typed during that save if the page then closed.
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingLogsRef.current.size > 0 && hasUnsavedRef.current) {
        saveWorkoutLogs()
        e.preventDefault()
        e.returnValue = ''
      }
    }

    // iOS-specific: pagehide fires more reliably than beforeunload
    const handlePageHide = () => {
      if (pendingLogsRef.current.size > 0 && hasUnsavedRef.current) {
        saveWorkoutLogs()
      }
    }
    
    // Handle "Update Workout" button click from CompleteWorkoutButton
    const handleForceSave = () => {
      console.log('💾 [ForceSave] Update Workout clicked, saving...')
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      saveWorkoutLogs()
    }

    // Awaitable force-save. CompleteWorkoutButton calls this before
    // POSTing /api/workouts/complete so the last debounced set never
    // races the completion (Halley bug, 2026-06-29).
    //
    // Re-audit fix (2026-08-26): the previous version looped on
    // pendingLogsRef.size === 0 — unreachable, since that ref mirrors
    // setLogs and never empties. Result: every Complete burned the full
    // 5s timeout with ~20-40 redundant upserts and reported timed_out on
    // 100% of completions. Now we loop on hasUnsavedRef (true dirtiness),
    // which saveWorkoutLogs clears on a successful commit — so once the
    // current state is durable and no new edit has landed, we return
    // immediately (typically well under 1s).
    const flushPendingSaves = async (timeoutMs = 5000): Promise<void> => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      const dirtyBefore = hasUnsavedRef.current
      const wasSaving = isSavingRef.current
      const start = Date.now()

      const timeLeft = () => timeoutMs - (Date.now() - start)
      const waitForIdle = async () => {
        while (isSavingRef.current && timeLeft() > 0) {
          await new Promise((r) => setTimeout(r, 40))
        }
      }

      // Loop until nothing is dirty and nothing is saving, or timeout.
      // Each iteration: let any in-flight save finish, then if still dirty
      // kick a fresh save (which clears the flag on success).
      while (timeLeft() > 0) {
        await waitForIdle()
        if (!hasUnsavedRef.current) break
        await saveWorkoutLogs()
      }
      await waitForIdle() // settle a save started on the last iteration

      const waitedMs = Date.now() - start
      postDiagnostic({
        event_type: 'flush_before_complete',
        workout_log_id: workoutLogIdRef.current,
        n_pending_rows: hasUnsavedRef.current ? pendingLogsRef.current.size : 0,
        context: {
          was_dirty_at_complete: dirtyBefore,
          was_saving_in_progress: wasSaving,
          waited_ms: waitedMs,
          timed_out: hasUnsavedRef.current && waitedMs >= timeoutMs,
        },
      })
    }
    ;(window as unknown as { __cmpdFlushWorkoutSaves?: () => Promise<void> }).__cmpdFlushWorkoutSaves = flushPendingSaves

    // Handle phone lock, app switch, tab switch
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('forceSaveWorkout', handleForceSave)
    window.addEventListener('pagehide', handlePageHide)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('forceSaveWorkout', handleForceSave)
      window.removeEventListener('pagehide', handlePageHide)
      delete (window as unknown as { __cmpdFlushWorkoutSaves?: () => Promise<void> }).__cmpdFlushWorkoutSaves
      // Force save on unmount
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      if (pendingLogsRef.current.size > 0 && hasUnsavedRef.current) {
        saveWorkoutLogs()
      }
    }
  }, [])

  // Fire-and-forget client diagnostic. Shipped 2026-08-17 to investigate
  // why ~88% of completed workouts land with zero set_logs. Never blocks
  // the save path, never surfaces errors — pure observability. Rows go to
  // the client_diagnostic_events table for super_admin analysis.
  const postDiagnostic = (payload: {
    event_type: 'save_attempt' | 'save_success' | 'save_failure' | 'flush_before_complete'
    workout_log_id?: string | null
    n_pending_rows?: number | null
    n_rows_saved?: number | null
    error_code?: string | null
    error_message?: string | null
    context?: Record<string, unknown>
  }) => {
    // Only failures are sent now. save_attempt / save_success existed to
    // chase the 2026-08 empty-completion bug, which is closed — and they cost
    // two extra round trips on EVERY set save (400 of them in a 4-hour window
    // of production logs). They were also keepalive requests, and browsers
    // cap in-flight keepalive traffic: flooding it competes with the one
    // keepalive request that must land, the workout completion itself.
    if (payload.event_type === 'save_attempt' || payload.event_type === 'save_success') return
    try {
      fetch('/api/log/client-diagnostic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true, // survives page unload / iOS backgrounding
        body: JSON.stringify({
          ...payload,
          workout_id: workoutId,
          scheduled_date: scheduledDate || null,
          context: {
            ...(payload.context || {}),
            user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
            online: typeof navigator !== 'undefined' ? navigator.onLine : null,
          },
        }),
      }).catch(() => {})
    } catch {
      // Never let telemetry break the save flow
    }
  }

  // Main + finisher exercises unioned, for name/uuid snapshot lookups
  // (finishers live in a separate prop — see the cascade fix note in the
  // save mapper below).
  const allExercisesForLookup = [
    ...exercises,
    ...finishers.flatMap(f => f.exercises),
  ]

  const saveWorkoutLogs = async () => {
    // Prevent concurrent saves. Set requeue flag so finally re-fires once
    // the in-flight save completes — otherwise any set typed during the
    // in-flight window would be stranded in pendingLogsRef with no debounce
    // to pick it up (audit fix, 2026-08-23).
    if (isSavingRef.current) {
      requeueSaveRef.current = true
      return
    }

    const logsToProcess = pendingLogsRef.current
    if (logsToProcess.size === 0) return

    isSavingRef.current = true
    setSaving(true)
    // We are about to persist the current state. Mark clean NOW (before
    // the await) so that any edit landing DURING this save re-sets the
    // flag → another save. On failure we set it back to dirty in catch.
    hasUnsavedRef.current = false
    // Do NOT clear saveError here. If a previous save failed and the user
    // types more data, they'd see the error flash away then reappear —
    // easy to miss. We only clear on ACTUAL success (below). This is part
    // of the Aug 2026 diagnostic push: silent save failures were the top
    // theory for the 88% completed-with-no-sets rate.

    // Snapshot pending size before we start — telemetry needs this even
    // if we early-return on some downstream branch.
    const nPending = logsToProcess.size
    postDiagnostic({
      event_type: 'save_attempt',
      n_pending_rows: nPending,
      workout_log_id: workoutLogIdRef.current,
    })

    console.log('[saveWorkoutLogs] Starting save for workout:', workoutId)
    console.log('[saveWorkoutLogs] Logs to save:', Array.from(logsToProcess.values()))
    
    try {
      const user = await getVerifiedUser(supabase)
      if (!user) {
        console.log('[saveWorkoutLogs] No user found!')
        // Silent JWT-expiry pattern — top hypothesis for the 88%
        // completed-with-zero-sets failure rate. Report so we can measure
        // how often this actually happens in the wild.
        postDiagnostic({
          event_type: 'save_failure',
          workout_log_id: workoutLogIdRef.current,
          n_pending_rows: nPending,
          error_code: 'no_user',
          error_message: 'no verified session — likely JWT expired or session lost',
        })
        hasUnsavedRef.current = true // didn't persist; still dirty
        setSaveError(true)
        return
      }
      console.log('[saveWorkoutLogs] User:', user.id)

      let logId = workoutLogIdRef.current

      // Create or get workout log.
      // CRITICAL: this lookup MUST use the same key as loadTodaySession
      // — (client_id, workout_id, scheduled_date) — or we end up with
      // sets scattered across two workout_log rows. The previous lookup
      // used `completed_at >= now-24h` which mismatched on workouts the
      // user came back to finish >24h later (Halley bug, 2026-06-29).
      // The DB-side UNIQUE constraint added in the same PR is the
      // belt-and-braces.
      if (!logId) {
        const effectiveScheduledDate = scheduledDate || formatDateToString(new Date())

        const { data: existingLog, error: existingLogError } = await supabase
          .from('workout_logs')
          .select('id')
          .eq('client_id', user.id)
          .eq('workout_id', workoutId)
          .eq('scheduled_date', effectiveScheduledDate)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        console.log('[saveWorkoutLogs] Existing log check:', existingLog, 'Error:', existingLogError?.message)

        if (existingLog) {
          logId = existingLog.id
        } else {
          const insertData = {
            client_id: user.id,
            workout_id: workoutId,
            completed_at: new Date().toISOString(),
            scheduled_date: effectiveScheduledDate
          }
          console.log('[saveWorkoutLogs] Creating new workout_log:', insertData)

          const { data: newLog, error: logError } = await supabase
            .from('workout_logs')
            .insert(insertData)
            .select('id')
            .single()

          console.log('[saveWorkoutLogs] Created workout_log:', newLog, 'Error:', logError?.message)

          if (logError) {
            // If the unique index trips, the row was just created by a
            // concurrent save — re-query and use the winner.
            const { data: raceWinner } = await supabase
              .from('workout_logs')
              .select('id')
              .eq('client_id', user.id)
              .eq('workout_id', workoutId)
              .eq('scheduled_date', effectiveScheduledDate)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle()
            if (!raceWinner) throw logError
            logId = raceWinner.id
          } else {
            logId = newLog.id
          }
        }

        setWorkoutLogId(logId)
        workoutLogIdRef.current = logId
      }

      // Build set logs for upsert. Include rows that are either logged
      // (have weight/reps/steps) OR deliberately skipped (is_skipped=true);
      // skip purely-empty rows so we don't insert blanks. Audit fix
      // (2026-08-23): steps_completed is now persisted — previously
      // steps-based exercises were silently dropped by this filter.
      // An empty row IS sent when that row is already in the database: it
      // is an undo (Undo skip, cardio Undo), and dropping it left the old
      // is_skipped=true / reps_completed=1 in place, so the set came back
      // skipped or done after a reload. Written as nulls + is_skipped=false,
      // the same shape a per-set skip row already has, which every set_logs
      // reader either filters out (weight/reps not null) or already handles.
      const logsToSave = Array.from(logsToProcess.values())
        // Only sets for an exercise that is in this workout now. A set restored
        // from a row whose exercise the coach has since removed or replaced
        // has exercise_id null; sending it back inserted a fresh nameless copy
        // on every save (ON CONFLICT never matches a null).
        .filter(log => !!log.exercise_id && allExercisesForLookup.some(e => e.id === log.exercise_id))
        .filter(log =>
          log.weight_kg !== null ||
          log.reps_completed !== null ||
          (log.steps_completed !== null && log.steps_completed !== undefined) ||
          log.is_skipped === true ||
          persistedKeysRef.current.has(`${log.exercise_id}-${log.set_number}`)
        )
        .map(log => {
          // Check if this exercise was swapped
          const swapped = swappedExercisesRef.current.get(log.exercise_id)
          // Get exercise_uuid + name for cross-workout history lookup.
          // Re-audit fix (2026-08-26): include finisher exercises in the
          // lookup — they live in the separate `finishers` prop, so a
          // main-exercises-only find() left their set_logs with a null
          // snapshot, re-opening the cascade gap for finishers.
          const exercise = allExercisesForLookup.find(e => e.id === log.exercise_id)
          return {
            workout_log_id: logId,
            exercise_id: log.exercise_id,
            exercise_uuid: exercise?.exercise_uuid || null,
            user_id: user.id,  // For access control and queries
            set_number: log.set_number,
            weight_kg: log.weight_kg,
            reps_completed: log.reps_completed,
            steps_completed: log.steps_completed ?? null,
            // Snapshot the ORIGINAL slot name at save time. Cascade fix
            // (2026-08-26): trainer program edits delete + recreate
            // workout_exercises rows; the FK is now SET NULL so this row
            // survives — but exercise_id goes null, so the snapshot is
            // what keeps history queryable by exercise name.
            exercise_name: exercise?.exercise_name || null,
            swapped_exercise_name:
              log.swapped_exercise_name !== undefined ? log.swapped_exercise_name : (swapped?.newName || null),
            is_skipped: log.is_skipped === true,
          }
        })

      console.log('[saveWorkoutLogs] Saving set_logs:', logsToSave.length, 'entries')

      // If we started with pending rows but they all got filtered out (no
      // weight/reps/skip flag), that's diagnostic — user typed something
      // that didn't pass the filter. Report as a success with 0 rows so we
      // can distinguish "nothing to save" from "save silently dropped".
      if (logsToSave.length === 0 && nPending > 0) {
        postDiagnostic({
          event_type: 'save_success',
          workout_log_id: logId,
          n_pending_rows: nPending,
          n_rows_saved: 0,
          context: { reason: 'all_pending_rows_filtered_out' },
        })
      }

      if (logsToSave.length > 0) {
        console.log('[saveWorkoutLogs] Set logs data:', logsToSave)

        // Upsert against the unique constraint (workout_log_id, exercise_id,
        // set_number) added in migration 20260225. The previous code had a
        // delete+insert fallback for "constraint might not exist yet" — that
        // fallback was a data-loss footgun: if the delete succeeded but the
        // insert failed (network drop, 5xx, JWT expiry mid-call), every
        // saved set for the workout was gone. Removed 2026-06-29 as part
        // of the Halley fix. The upsert is the only path now; on error we
        // surface to the user via saveError so they can retry.
        // Mark these rows as possibly in the database before the call: if
        // the write lands but the response is lost, a later undo still has
        // to overwrite it.
        logsToSave.forEach(l => persistedKeysRef.current.add(`${l.exercise_id}-${l.set_number}`))
        const { data: upsertResult, error: setError } = await supabase
          .from('set_logs')
          .upsert(logsToSave, {
            onConflict: 'workout_log_id,exercise_id,set_number',
            ignoreDuplicates: false
          })
          .select()

        console.log('[saveWorkoutLogs] Upsert result:', upsertResult, 'Error:', setError?.message)

        if (setError) throw setError

        // Report successful upsert with actual rows-saved count.
        postDiagnostic({
          event_type: 'save_success',
          workout_log_id: logId,
          n_pending_rows: nPending,
          n_rows_saved: Array.isArray(upsertResult) ? upsertResult.length : logsToSave.length,
        })

        // Clear the saveError banner now that we've actually landed data.
        // (See rationale near the top of this function — we intentionally
        // don't clear on retry-attempt, only on real success.)
        setSaveError(false)

        console.log('[saveWorkoutLogs] ✅ Save complete!')
      }
    } catch (err) {
      console.error('[saveWorkoutLogs] ❌ Failed to save workout logs:', err)
      // Full failure telemetry — the whole point of this diagnostic pass.
      // Extract Postgres error code if it's a Supabase error shape.
      const errObj = err as { code?: string; message?: string; details?: string; hint?: string } | Error
      postDiagnostic({
        event_type: 'save_failure',
        workout_log_id: workoutLogIdRef.current,
        n_pending_rows: nPending,
        error_code: (errObj as { code?: string })?.code || null,
        error_message: errObj instanceof Error ? errObj.message : String((errObj as { message?: string })?.message || err),
        context: {
          details: (errObj as { details?: string })?.details || null,
          hint: (errObj as { hint?: string })?.hint || null,
        },
      })
      hasUnsavedRef.current = true // save failed → still dirty, retry later
      setSaveError(true)
    } finally {
      isSavingRef.current = false
      setSaving(false)
      // Consume the requeue flag. If someone tried to save while we were
      // busy, kick another save now — otherwise their typing is stranded
      // (audit fix, 2026-08-23). Uses setTimeout(0) so state settles first.
      if (requeueSaveRef.current) {
        requeueSaveRef.current = false
        setTimeout(() => {
          if (pendingLogsRef.current.size > 0 && !isSavingRef.current) {
            saveWorkoutLogs()
          }
        }, 0)
      }
    }
  }

  // Get display name for exercise (swapped or original)
  const getExerciseDisplayName = (exercise: WorkoutExercise) => {
    const swapped = swappedExercises.get(exercise.id)
    return swapped ? swapped.newName : exercise.exercise_name
  }

  const exerciseGroups = groupExercises(exercises)

  // Extract per-exercise logs from the session-level setLogs map so we
  // can pass them down to ExerciseCard as existingLogs.
  const getExistingLogsForExercise = (exerciseId: string) => {
    // Re-audit fix (2026-08-26): include steps_completed. Without it, a
    // steps-based exercise saved this session showed "—" (unlogged) on
    // reload despite the value being in state/DB — the exact symptom the
    // steps-persistence fix closed, resurfacing on restore.
    const logs: { set_number: number; weight_kg: number | null; reps_completed: number | null; steps_completed?: number | null; is_skipped?: boolean }[] = []
    setLogs.forEach((log, key) => {
      if (key.startsWith(`${exerciseId}-`)) {
        logs.push({
          set_number: log.set_number,
          weight_kg: log.weight_kg,
          reps_completed: log.reps_completed,
          steps_completed: log.steps_completed ?? null,
          is_skipped: log.is_skipped === true,
        })
      }
    })
    return logs.length > 0 ? logs : undefined
  }

  // ---------- Where the client is in the session ----------
  // An exercise is complete when it was skipped, or every set is logged or
  // skipped (cardio: marked complete). Same rule ExerciseCard draws with.
  const isComplete = (exercise: WorkoutExercise) =>
    isExerciseComplete(
      exercise.sets,
      getExerciseDisplayName(exercise),
      (setNumber) => setLogs.get(`${exercise.id}-${setNumber}`),
      skips.has(exercise.id),
    )

  const mainComplete = exercises.map(isComplete)
  const firstIncompleteMain = mainComplete.indexOf(false)

  // The focus exercise: first incomplete main exercise, then (once those
  // are done) the first incomplete exercise in a non-EMOM finisher. In a
  // superset the client alternates, so every unfinished exercise in that
  // superset opens together.
  const exerciseLists = [exercises, ...finishers.filter(f => !f.isEmom).map(f => f.exercises)]
  const focusExercise = sessionLoaded
    ? exerciseLists.flat().find(e => !isComplete(e))
    : undefined
  const focusId = focusExercise?.id ?? null
  const currentIds = new Set<string>()
  if (focusExercise) {
    currentIds.add(focusExercise.id)
    if (focusExercise.superset_group) {
      const pool = exerciseLists.find(list => list.includes(focusExercise)) || []
      pool
        .filter(e => e.superset_group === focusExercise.superset_group && !isComplete(e))
        .forEach(e => currentIds.add(e.id))
    }
  }

  // Hand progress to the header ("Exercise N of M" + segments).
  const setProgress = useWorkoutProgressSetter()
  const progressKey = sessionLoaded
    ? `${mainComplete.map(c => (c ? 1 : 0)).join('')}|${firstIncompleteMain}`
    : ''
  useEffect(() => {
    if (!setProgress || !sessionLoaded) return
    setProgress({
      complete: mainComplete,
      currentIndex: firstIncompleteMain === -1 ? null : firstIncompleteMain,
      ids: exercises.map(e => e.id),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressKey, setProgress])

  // Finishing an exercise no longer jumps the page: the finished card stays
  // open with a "Next: ..." button (the client may still be resting or
  // checking the numbers), and the next exercise opens below it.
  // The next unfinished exercise after each one, in screen order.
  // EMOM finishers are rounds, not exercise cards, so Next can't open them
  // (same list the focus logic uses).
  const orderedExercises = exerciseLists.flat()
  const nextAfter = (exercise: WorkoutExercise) => {
    const i = orderedExercises.indexOf(exercise)
    const next = i === -1 ? undefined : orderedExercises.slice(i + 1).find(e => !isComplete(e))
    return next ? { id: next.id, name: getExerciseDisplayName(next) } : null
  }

  const renderExerciseCard = (exercise: WorkoutExercise, idx: number, isInSuperset: boolean = false) => {
    const displayName = getExerciseDisplayName(exercise)
    const oneRM = find1RM(displayName, oneRMs)
    const intensityType = exercise.sets[0]?.intensity_type || 'rir'
    const intensityValue = exercise.sets[0]?.intensity_value || '2'
    const calculatedWeight = calculateWeight(intensityType, intensityValue, oneRM)
    // Look up previous logs by EFFECTIVE exercise name so a swapped slot
    // shows the swapped exercise's last-week data, not the original's.
    // previousLogs is keyed by lowercased name (see loadPreviousLogs).
    const prevLogs = previousLogs.get(displayName.trim().toLowerCase()) || []
    const swap = swappedExercises.get(exercise.id)

    // Find personal best for this exercise
    const pb = personalBests.find(p =>
      p.exercise_name.toLowerCase() === displayName.toLowerCase()
    )

    return (
      <ExerciseCard
        key={exercise.id}
        exerciseId={exercise.id}
        exerciseName={exercise.exercise_name}
        index={idx}
        sets={exercise.sets}
        notes={exercise.notes}
        supersetGroup={isInSuperset ? undefined : exercise.superset_group}
        tutorialUrl={exercise.tutorial_url}
        tutorialSteps={exercise.tutorial_steps}
        intensitySummary={formatIntensity(intensityType, intensityValue)}
        calculatedWeight={calculatedWeight}
        previousLogs={prevLogs}
        existingLogs={getExistingLogsForExercise(exercise.id)}
        personalBest={pb ? { weight_kg: pb.weight_kg, reps: pb.reps } : null}
        onLogUpdate={handleLogUpdate}
        onSetSkipToggle={handleSetSkipToggle}
        onExerciseSwap={handleExerciseSwap}
        workoutExerciseId={exercise.id}
        workoutId={workoutId}
        scheduledDate={scheduledDate || formatDateToString(new Date())}
        existingSwap={swap ? { newName: swap.newName, isCustom: swap.isCustom } : null}
        existingSkip={skips.get(exercise.id) ?? null}
        isCurrent={currentIds.has(exercise.id)}
        isDone={isComplete(exercise)}
        nextExercise={nextAfter(exercise)}
        onSkipChange={(exId, next) => {
          setSkips((prev) => {
            const m = new Map(prev)
            if (next === null) m.delete(exId)
            else m.set(exId, next)
            return m
          })
        }}
      />
    )
  }

  // Superset: a yellow rail down the left groups the exercises, no box.
  const renderSuperset = (
    group: { exercises: WorkoutExercise[]; supersetGroup?: string },
    indexOf: (exercise: WorkoutExercise) => number,
  ) => (
    <div key={group.supersetGroup} className="relative pl-3.5">
      <span aria-hidden="true" className="absolute left-0 top-1 bottom-1 w-[3px] rounded-full bg-yellow-400/70" />
      <p className="text-[13.5px] font-medium text-yellow-400 px-1 pt-1 mb-1.5">Superset</p>
      <div className="space-y-2.5">
        {group.exercises.map((exercise) => (
          <div key={exercise.id}>
            {renderExerciseCard(exercise, indexOf(exercise), true)}
          </div>
        ))}
      </div>
    </div>
  )

  const tagClass = 'h-7 px-3 rounded-full bg-white/10 text-zinc-300 text-[13px] font-medium inline-flex items-center'

  return (
    <div className="space-y-2.5 relative">
      {/* Floating auto-save indicator */}
      <div className="sticky top-2 z-20 flex justify-end pointer-events-none">
        <SaveIndicator
          saving={saving}
          error={saveError}
          onRetry={() => {
            // Manual retry — force-save any pending state. saveWorkoutLogs
            // guards against concurrent runs on its own, so tapping while
            // one is already in flight is safe.
            if (pendingLogsRef.current.size > 0) {
              saveWorkoutLogs()
            } else {
              // Nothing pending — user tapped retry but there's nothing to
              // retry. Clear the error since state is actually clean.
              setSaveError(false)
            }
          }}
        />
      </div>

      {exerciseGroups.map((group) => {
        if (group.type === 'superset') {
          return renderSuperset(group, (exercise) => exercises.indexOf(exercise))
        } else {
          const exercise = group.exercises[0]
          return renderExerciseCard(exercise, exercises.indexOf(exercise), false)
        }
      })}

      {/* Finishers */}
      {finishers.map((finisher) => {
        const finisherExerciseGroups = groupExercises(finisher.exercises)
        const emomTag = finisher.isEmom
          ? `EMOM${finisher.emomInterval ? ` ${finisher.emomInterval >= 60 ? `${finisher.emomInterval / 60} min` : `${finisher.emomInterval}s`}` : ''}`
          : null
        const roundsDone = emomRoundsCompleted.get(finisher.id)?.size || 0
        const totalRounds = getEmomRounds(finisher)

        return (
          <section key={finisher.id} className="!mt-7 space-y-2.5">
            {/* Finisher header */}
            <div className="px-1">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[17px] font-semibold text-white">Finisher</h2>
                {(emomTag || finisher.isSuperset) && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {emomTag && <span className={tagClass}>{emomTag}</span>}
                    {finisher.isSuperset && <span className={tagClass}>Superset</span>}
                  </div>
                )}
              </div>
              <p className="text-[14px] text-zinc-400 mt-0.5">{finisher.name}</p>

              {/* Hyrox details - show if any exercise has hyrox data */}
              {finisher.category === 'hyrox' && finisher.exercises.some(ex => ex.sets.some(s => s.hyrox_station || s.hyrox_distance)) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {finisher.exercises.map(ex => {
                    const hyroxSet = ex.sets.find(s => s.hyrox_station || s.hyrox_distance)
                    if (!hyroxSet) return null
                    return (
                      <div key={ex.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                        {hyroxSet.hyrox_station && (
                          <span className={tagClass}>{hyroxSet.hyrox_station}</span>
                        )}
                        {hyroxSet.hyrox_distance && (
                          <span className="text-zinc-300">
                            {hyroxSet.hyrox_distance}{hyroxSet.hyrox_unit || 'm'}
                          </span>
                        )}
                        {hyroxSet.hyrox_target_time && (
                          <span className="text-yellow-400 font-medium">
                            Target {hyroxSet.hyrox_target_time}
                          </span>
                        )}
                        {hyroxSet.hyrox_weight_class && (
                          <span className={tagClass}>{hyroxSet.hyrox_weight_class}</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Finisher exercises - EMOM gets round-based view, others get normal sets */}
            {finisher.isEmom ? (
              /* EMOM round-based view */
              <div className="bg-white/[0.075] rounded-3xl px-[18px] py-3">
                <div>
                  {finisher.exercises.map((exercise, idx) => {
                    const firstSet = exercise.sets[0]
                    return (
                      <div key={exercise.id} className="flex items-center gap-3 py-2.5 border-b border-white/10 last:border-b-0">
                        <span className="w-7 h-7 rounded-full bg-white/10 text-zinc-300 flex items-center justify-center text-[13px] font-semibold shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-white text-[15px] font-medium flex-1 min-w-0">{exercise.exercise_name}</span>
                        <span className="text-zinc-400 text-[14px] shrink-0">
                          {firstSet?.cardio_value && firstSet?.cardio_unit
                            ? `${firstSet.cardio_value} ${firstSet.cardio_unit}`
                            : firstSet?.reps || '?'}
                        </span>
                      </div>
                    )
                  })}
                </div>

                {/* Round progress */}
                <div className="mt-3 pt-4 border-t border-white/10">
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-[15px] font-semibold text-white">Rounds</span>
                    <span className="text-[14px] text-zinc-400 tabular-nums">
                      {roundsDone} of {totalRounds}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: totalRounds }, (_, i) => i + 1).map(round => {
                      const completed = emomRoundsCompleted.get(finisher.id)?.has(round) || false
                      return (
                        <button
                          key={round}
                          type="button"
                          onClick={() => toggleEmomRound(finisher.id, round)}
                          aria-label={`Round ${round}`}
                          aria-pressed={completed}
                          className={`w-11 h-11 rounded-full text-[15px] font-semibold flex items-center justify-center transition-colors active:scale-95 ${
                            completed
                              ? 'bg-yellow-400 text-black'
                              : 'bg-white/10 text-zinc-300'
                          }`}
                        >
                          {completed ? <Check className="w-5 h-5" strokeWidth={2.5} /> : round}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* All rounds done */}
                {roundsDone === totalRounds && (
                  <div className="mt-4 mb-1 flex items-center gap-2 text-[15px] font-medium text-white">
                    <CircleCheck className="w-[22px] h-[22px] text-yellow-400" />
                    Finisher complete
                  </div>
                )}
              </div>
            ) : (
              /* Normal set-based view for non-EMOM finishers */
              <div className="space-y-2.5">
                {finisherExerciseGroups.map((group) => {
                  if (group.type === 'superset') {
                    return renderSuperset(group, (exercise) => exercises.length + finisher.exercises.indexOf(exercise))
                  } else {
                    const exercise = group.exercises[0]
                    return (
                      <div key={exercise.id}>
                        {renderExerciseCard(exercise, exercises.length + finisher.exercises.indexOf(exercise), false)}
                      </div>
                    )
                  }
                })}
              </div>
            )}
          </section>
        )
      })}
      
      {/* Auto-save indicator: silent on happy path. Errors surface via the
          sticky SaveIndicator at the top of the workout list. */}
    </div>
  )
}

// Debounce is now handled via useEffect in WorkoutClient
