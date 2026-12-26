'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, Moon, Play, X } from 'lucide-react'
import { createClient } from '../lib/supabase/client'

interface WorkoutSchedule {
  dayOfWeek: number
  workoutId: string
  workoutName: string
  programName: string
  programCategory: string
  clientProgramId: string
  weekNumber?: number // which template week this entry belongs to
}

interface WorkoutCalendarProps {
  scheduleByDay: Record<number, WorkoutSchedule[]>
  scheduleByWeekAndDay?: Record<number, Record<number, WorkoutSchedule[]>> // Week-specific schedules
  completedWorkouts: Record<string, boolean>
  /** Date → actual completed workout info from workout_completions. Lets the
   *  calendar navigate past completed days to the REAL logged workout rather
   *  than the week-computed one, which may differ (e.g. historical logs
   *  recorded against Week 1 workouts). */
  completionsByDate?: Record<string, {
    workout_id: string
    client_program_id: string | null
    workout_log_id: string | null
  }>
  compact?: boolean // For home screen - smaller version
  programStartDate?: string // Earliest active program start date
  maxWeek?: number // Maximum week number in the program
  /** Per-program week metadata (clientProgramId → start + maxWeek). When
   *  present, the calendar computes each program's own current week
   *  instead of one global week — matches the dashboard's Today card for
   *  multi-program clients (re-audit fix 2026-08-26). */
  programWeekMeta?: Record<string, { startDate: string | null; maxWeek: number; bought?: boolean }>
}

interface WorkoutLogDetail {
  id: string
  exerciseName: string
  sets: { setNumber: number; weight: number; reps: number }[]
}

/** Workout-level meta loaded alongside the per-exercise details. Drives the
 *  "Completed with trainer" badge in the View Log modal. trainer_id non-null
 *  means a trainer ran the coaching/complete endpoint for this session. */
interface WorkoutLogMeta {
  trainerId: string | null
  trainerName: string | null
}

export default function WorkoutCalendar({ scheduleByDay, scheduleByWeekAndDay, completedWorkouts, completionsByDate, compact = false, programStartDate, maxWeek = 1, programWeekMeta }: WorkoutCalendarProps) {
  const [mounted, setMounted] = useState(false)
  const [today, setToday] = useState(new Date())
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [workoutDetails, setWorkoutDetails] = useState<WorkoutLogDetail[] | null>(null)
  const [workoutMeta, setWorkoutMeta] = useState<WorkoutLogMeta | null>(null)
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [showingDetailsFor, setShowingDetailsFor] = useState<string | null>(null)
  const supabase = createClient()

  const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const fullDayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  
  // Convert JS getDay() (0=Sun) to Monday-first index (0=Mon)
  const toMondayFirstIndex = (jsDay: number) => (jsDay + 6) % 7

  useEffect(() => {
    setMounted(true)
    setToday(new Date())
    setCurrentMonth(new Date())
  }, [])

  // Format date to YYYY-MM-DD in local timezone
  const formatDateLocal = (date: Date): string => {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  // Calculate which week number a date falls into based on program start
  const getWeekNumberForDate = (date: Date): number => {
    if (!programStartDate) return 1
    
    const programStart = new Date(programStartDate + 'T00:00:00')
    const dateStart = new Date(date)
    dateStart.setHours(0, 0, 0, 0)
    
    // If date is before program start, return week 1
    if (dateStart < programStart) return 1
    
    // Calculate days since program start
    const diffTime = dateStart.getTime() - programStart.getTime()
    // Round, not floor: across a daylight-saving change the gap between two
    // local midnights is an hour short, which put a program's start weekday
    // in the previous week.
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24))
    
    const weekNum = Math.floor(diffDays / 7) + 1

    // Linear progression: clamp at the last week once the program ends, so
    // the calendar keeps showing the trainer's latest week until they
    // extend the program.
    if (maxWeek > 0) {
      return Math.min(weekNum, maxWeek)
    }
    return weekNum
  }

  // Per-program current week for a given date (re-audit fix 2026-08-26).
  // Mirrors dashboard/route.ts currentWeekForProgram.
  const weekForProgramOnDate = (clientProgramId: string, date: Date): number => {
    const meta = programWeekMeta?.[clientProgramId]
    if (!meta?.startDate) return getWeekNumberForDate(date) // fallback to global
    const programStart = new Date(meta.startDate + 'T00:00:00')
    const dateStart = new Date(date)
    dateStart.setHours(0, 0, 0, 0)
    if (dateStart < programStart) return 1
    // Round, for the same daylight-saving reason as above.
    const diffDays = Math.round((dateStart.getTime() - programStart.getTime()) / (1000 * 60 * 60 * 24))
    const rawWeek = Math.floor(diffDays / 7) + 1
    return meta.maxWeek > 0 ? Math.min(rawWeek, meta.maxWeek) : rawWeek
  }

  // Get workouts for a specific date (using week-specific schedule if available)
  const getWorkoutsForDate = (date: Date): WorkoutSchedule[] => {
    const dayOfWeek = date.getDay() // JS day (0=Sun)

    // If no week-specific data exists at all, fallback to legacy scheduleByDay
    if (!scheduleByWeekAndDay || Object.keys(scheduleByWeekAndDay).length === 0) {
      return scheduleByDay[dayOfWeek] || []
    }

    // Per-program path: when we have per-program metadata, gather every
    // week's entries for this day-of-week and keep only those whose
    // weekNumber matches their OWN program's current week for this date.
    // This is the multi-program-correct version of the old single-week
    // lookup (which showed program B's week-N template on the wrong day).
    if (programWeekMeta && Object.keys(programWeekMeta).length > 0) {
      const out: WorkoutSchedule[] = []
      for (const weekStr of Object.keys(scheduleByWeekAndDay)) {
        const weekNum = Number(weekStr)
        const entries = scheduleByWeekAndDay[weekNum]?.[dayOfWeek] || []
        for (const entry of entries) {
          const entryWeek = entry.weekNumber ?? weekNum
          // A bought program has no training days before it starts. One they
          // did early still shows.
          const meta = programWeekMeta[entry.clientProgramId]
          if (meta?.bought && meta.startDate && formatDateLocal(date) < meta.startDate && !isWorkoutCompleted(date, entry, false)) continue
          if (entryWeek === weekForProgramOnDate(entry.clientProgramId, date)) {
            out.push(entry)
          }
        }
      }
      return out
    }

    // Single-program (or no per-program meta): original global-week lookup.
    const weekNum = getWeekNumberForDate(date)
    if (scheduleByWeekAndDay?.[weekNum]?.[dayOfWeek] !== undefined) {
      return scheduleByWeekAndDay[weekNum][dayOfWeek]
    }
    return []
  }

  // Check if a specific workout is completed for a date.
  // Three-tier match (most specific first):
  //   1. date + workout_id + client_program_id  — exact
  //   2. date + workout_id                       — program-agnostic
  //   3. date alone                              — ANY completion that day
  // Tier 3 is important: historical completions were sometimes logged with
  // Week 1 workout_ids even when the calendar's week-cycling expects a Week
  // 2/3/4 workout_id for that date. Without tier 3 those legit completions
  // would render red.
  // The last argument `allowDateOnlyFallback` gates the tier-3 lookup so
  // days with multiple workouts don't false-positive every workout when
  // only one was actually completed. Audit fix (2026-08-23): previously
  // the tier-3 fallback fired for ALL workouts on a day where ANY
  // completion existed — a day with 2 workouts and 1 done rendered as
  // fully completed AND the 'partial' state was unreachable.
  const isWorkoutCompleted = (date: Date, workout: WorkoutSchedule, allowDateOnlyFallback = true): boolean => {
    const dateStr = formatDateLocal(date)
    const keyWithProgram = `${dateStr}:${workout.workoutId}:${workout.clientProgramId}`
    const keyWithoutProgram = `${dateStr}:${workout.workoutId}`
    if (completedWorkouts[keyWithProgram] === true) return true
    if (completedWorkouts[keyWithoutProgram] === true) return true
    if (allowDateOnlyFallback && completedWorkouts[dateStr] === true) return true
    return false
  }

  // Get status for a specific date
  const getDateStatus = (date: Date): 'completed' | 'partial' | 'skipped' | 'upcoming' | 'rest' => {
    const workouts = getWorkoutsForDate(date)

    if (workouts.length === 0) return 'rest'

    const todayStart = new Date(today)
    todayStart.setHours(0, 0, 0, 0)
    const dateStart = new Date(date)
    dateStart.setHours(0, 0, 0, 0)

    // If date is before program started, treat as rest (not skipped)
    if (programStartDate) {
      const programStart = new Date(programStartDate + 'T00:00:00')
      if (dateStart < programStart) {
        return 'rest'
      }
    }

    // Only allow the tier-3 (date-only) fallback when there's exactly one
    // workout scheduled that day — otherwise it aliases per-workout
    // completions to "everything done" (see comment on isWorkoutCompleted).
    const allowFallback = workouts.length === 1
    const completedCount = workouts.filter(w => isWorkoutCompleted(date, w, allowFallback)).length

    if (completedCount === workouts.length) return 'completed'
    if (completedCount > 0) return 'partial'
    if (dateStart < todayStart) return 'skipped'
    return 'upcoming'
  }

  // Build the calendar grid + per-day metadata ONCE per (month, schedule,
  // completions, program) combination. Previously the status/workouts
  // helpers were called fresh inside render for every one of ~30 cells,
  // and again on every unrelated state change — slow on older phones.
  const { calendarDays, dayMeta } = useMemo(() => {
    const year = currentMonth.getFullYear()
    const month = currentMonth.getMonth()

    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)

    const days: (Date | null)[] = []
    const firstDayMondayIndex = toMondayFirstIndex(firstDay.getDay())
    for (let i = 0; i < firstDayMondayIndex; i++) {
      days.push(null)
    }
    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push(new Date(year, month, d))
    }

    const meta = new Map<
      string,
      {
        workouts: WorkoutSchedule[]
        status: 'completed' | 'partial' | 'skipped' | 'upcoming' | 'rest'
      }
    >()
    for (const date of days) {
      if (!date) continue
      const workouts = getWorkoutsForDate(date)
      const status = getDateStatus(date)
      meta.set(formatDateLocal(date), { workouts, status })
    }

    return { calendarDays: days, dayMeta: meta }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMonth, scheduleByDay, scheduleByWeekAndDay, completedWorkouts, programStartDate, maxWeek, today])

  const getStatusColor = (status: string) => {
    switch (status) {
      // One accent (Dec 2026 redesign): done is solid yellow, missed is
      // outlined and dim, upcoming is a plain filled day.
      case 'completed': return 'bg-yellow-400 border-yellow-400 text-black font-semibold'
      case 'partial': return 'bg-yellow-400/15 border-yellow-400/40 text-yellow-400'
      case 'skipped': return 'bg-transparent border-white/15 text-zinc-500'
      case 'upcoming': return 'bg-white/10 border-transparent text-white'
      case 'rest': return 'bg-transparent border-transparent text-zinc-600'
      default: return 'bg-white/[0.06] border-transparent text-zinc-500'
    }
  }

  // Fetch workout log details for a completed workout.
  // displayWorkoutId = the calendar's week-computed workout_id (used for UI
  //   state tracking so the same card's View Log / Hide Details toggles).
  // queryWorkoutId  = the ACTUAL workout_id from completionsByDate (used for
  //   the workout_logs lookup). Week-cycling + historical logs mean these can
  //   differ; the query has to use the real ID or set_logs come back empty.
  const fetchWorkoutDetails = async (date: Date, displayWorkoutId: string, queryWorkoutId?: string) => {
    const workoutId = queryWorkoutId || displayWorkoutId
    setLoadingDetails(true)
    setShowingDetailsFor(displayWorkoutId)
    setWorkoutDetails(null)
    setWorkoutMeta(null)

    try {
      const dateStr = formatDateLocal(date)

      console.log('🔍 [Calendar] Fetching details for workout:', workoutId, 'date:', dateStr)

      // Get current user for filtering
      const user = await getVerifiedUser(supabase)
      if (!user) {
        console.error('[Calendar] No user found for fetching workout details')
        setWorkoutDetails([])
        setLoadingDetails(false)
        return
      }
      
      console.log('[Calendar] User:', user.id)
      
      // Get workout log for this date - filter by client_id for RLS.
      // Also pull trainer info so the modal can show "Completed with trainer".
      const { data: workoutLogs, error: logError } = await supabase
        .from('workout_logs')
        .select('id, scheduled_date, completed_at, trainer_id, trainer:trainer_id (full_name)')
        .eq('client_id', user.id)
        .eq('workout_id', workoutId)
        .eq('scheduled_date', dateStr)
        .order('completed_at', { ascending: false })
        .limit(1)

      console.log('[Calendar] workout_logs query result:', workoutLogs, 'error:', logError?.message)

      if (logError) {
        console.error('[Calendar] Error fetching workout log:', logError)
      }

      if (workoutLogs && workoutLogs.length > 0) {
        const wl = workoutLogs[0] as { id: string; trainer_id: string | null; trainer?: { full_name: string | null } | { full_name: string | null }[] | null }
        console.log('[Calendar] Found workout_log:', wl.id, 'trainer:', wl.trainer_id)
        const trainer = Array.isArray(wl.trainer) ? wl.trainer[0] : wl.trainer
        setWorkoutMeta({ trainerId: wl.trainer_id, trainerName: trainer?.full_name ?? null })
        await fetchSetLogs(wl.id)
        setLoadingDetails(false)
        return
      }

      console.log('[Calendar] No workout_log found with scheduled_date, trying completed_at fallback...')

      // Fallback: Try with completed_at date range
      const { data: fallbackLogs, error: fallbackError } = await supabase
        .from('workout_logs')
        .select('id, completed_at, trainer_id, trainer:trainer_id (full_name)')
        .eq('client_id', user.id)
        .eq('workout_id', workoutId)
        .gte('completed_at', `${dateStr}T00:00:00`)
        .lte('completed_at', `${dateStr}T23:59:59`)
        .order('completed_at', { ascending: false })
        .limit(1)

      if (fallbackError) {
        console.error('Error fetching fallback workout log:', fallbackError)
      }

      if (fallbackLogs && fallbackLogs.length > 0) {
        const wl = fallbackLogs[0] as { id: string; trainer_id: string | null; trainer?: { full_name: string | null } | { full_name: string | null }[] | null }
        const trainer = Array.isArray(wl.trainer) ? wl.trainer[0] : wl.trainer
        setWorkoutMeta({ trainerId: wl.trainer_id, trainerName: trainer?.full_name ?? null })
        await fetchSetLogs(wl.id)
        setLoadingDetails(false)
        return
      }

      // FINAL fallback: any workout_log for this client + scheduled_date,
      // regardless of workout_id. Handles the case where the calendar's
      // week-cycling logic computed a different workout_id than what
      // actually got logged (e.g. trainer rearranged the program mid-
      // week, or an ad-hoc workout was swapped in). Prefer the one WITH
      // set_logs — the client's "no weights when viewing past workout"
      // complaint (2026-08-23) sometimes hits when we found an empty
      // shell instead of the row with real data.
      console.log('[Calendar] Both scheduled_date + completed_at lookups missed. Trying date-only fallback.')
      const { data: dateOnlyLogs, error: dateOnlyError } = await supabase
        .from('workout_logs')
        .select('id, workout_id, trainer_id, trainer:trainer_id (full_name)')
        .eq('client_id', user.id)
        .eq('scheduled_date', dateStr)
        .order('completed_at', { ascending: false })

      if (dateOnlyError) {
        console.error('[Calendar] date-only fallback failed:', dateOnlyError)
      }

      if (dateOnlyLogs && dateOnlyLogs.length > 0) {
        // Prefer the log that actually has set_logs attached.
        const logIds = dateOnlyLogs.map((r) => r.id)
        const { data: setCounts } = await supabase
          .from('set_logs')
          .select('workout_log_id')
          .in('workout_log_id', logIds)
        const countByLog = new Map<string, number>()
        setCounts?.forEach((row: { workout_log_id: string }) => {
          countByLog.set(row.workout_log_id, (countByLog.get(row.workout_log_id) || 0) + 1)
        })
        const bestLog =
          dateOnlyLogs.find((r) => (countByLog.get(r.id) || 0) > 0) || dateOnlyLogs[0]
        const wl = bestLog as { id: string; trainer_id: string | null; trainer?: { full_name: string | null } | { full_name: string | null }[] | null }
        console.log('[Calendar] date-only fallback picked workout_log:', wl.id, 'with', countByLog.get(wl.id) || 0, 'sets')
        const trainer = Array.isArray(wl.trainer) ? wl.trainer[0] : wl.trainer
        setWorkoutMeta({ trainerId: wl.trainer_id, trainerName: trainer?.full_name ?? null })
        await fetchSetLogs(wl.id)
        setLoadingDetails(false)
        return
      }

      // No logs found by any lookup path — this workout genuinely has
      // no data. Show the empty-state UI (handled by workoutDetails=[]).
      setWorkoutDetails([])
    } catch (err) {
      console.error('Failed to fetch workout details:', err)
      setWorkoutDetails([])
    }
    
    setLoadingDetails(false)
  }

  const fetchSetLogs = async (workoutLogId: string) => {
    console.log('[Calendar] Fetching set_logs for workout_log_id:', workoutLogId)
    
    // exercise_name is the save-time snapshot (cascade fix 2026-08-26) —
    // survives trainer program edits that delete the workout_exercises
    // row and null out exercise_id.
    const { data: setLogs, error: setLogsError } = await supabase
      .from('set_logs')
      .select(`
        exercise_id,
        set_number,
        weight_kg,
        reps_completed,
        exercise_name,
        swapped_exercise_name
      `)
      .eq('workout_log_id', workoutLogId)
      .order('exercise_id')
      .order('set_number')
    
    console.log('[Calendar] set_logs result:', setLogs?.length || 0, 'logs, error:', setLogsError?.message)
    
    if (setLogsError) {
      console.error('[Calendar] Error fetching set logs:', setLogsError)
      setWorkoutDetails([])
      return
    }
    
    if (!setLogs || setLogs.length === 0) {
      console.log('[Calendar] No set_logs found for this workout_log')
      setWorkoutDetails([])
      return
    }
    
    // Get exercise names from workout_exercises table (live templates
    // only — tombstoned rows have exercise_id null after the cascade fix)
    const exerciseIds = [...new Set(setLogs.map(l => l.exercise_id).filter(Boolean))]
    const { data: exercises } = exerciseIds.length > 0
      ? await supabase
          .from('workout_exercises')
          .select('id, exercise_name')
          .in('id', exerciseIds)
      : { data: [] as { id: string; exercise_name: string }[] }

    const exerciseNameMap = new Map(exercises?.map(e => [e.id, e.exercise_name]) || [])

    // Group by exercise. Name priority: swapped > snapshot > live template.
    // Group key: exercise_id when live, else the snapshot name (so
    // tombstoned rows for the same exercise still group together).
    const exerciseMap = new Map<string, WorkoutLogDetail>()

    setLogs.forEach(log => {
      const exerciseName =
        log.swapped_exercise_name ||
        (log as { exercise_name?: string | null }).exercise_name ||
        exerciseNameMap.get(log.exercise_id) ||
        'Unknown Exercise'
      const groupKey = log.exercise_id || `name:${exerciseName.toLowerCase()}`

      if (!exerciseMap.has(groupKey)) {
        exerciseMap.set(groupKey, {
          id: groupKey,
          exerciseName,
          sets: []
        })
      }

      exerciseMap.get(groupKey)!.sets.push({
        setNumber: log.set_number,
        weight: log.weight_kg || 0,
        reps: log.reps_completed || 0
      })
    })
    
    setWorkoutDetails(Array.from(exerciseMap.values()))
  }

  const closeDetails = () => {
    setShowingDetailsFor(null)
    setWorkoutDetails(null)
    setWorkoutMeta(null)
  }

  const closeDay = () => {
    setSelectedDate(null)
    closeDetails()
  }

  useEffect(() => {
    if (!selectedDate) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedDate(null)
        setShowingDetailsFor(null)
        setWorkoutDetails(null)
        setWorkoutMeta(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedDate])

  if (!mounted) {
    return <div className={`${compact ? 'h-48' : 'h-64'} bg-zinc-800 rounded-2xl animate-pulse`} />
  }

  return (
    <>
      {/* Calendar Card */}
      <div className="bg-white/[0.075] rounded-3xl p-4">
        {/* Month Header */}
        <div className="flex items-center justify-between mb-3">
          <h2 className={`font-semibold text-white ${compact ? 'text-sm' : 'text-base'}`}>
            {currentMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </h2>
          <div className="flex gap-1">
            <button
              onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))}
              className="p-1.5 bg-white/10 hover:bg-white/15 rounded-full transition-colors"
            >
              <svg className="w-3.5 h-3.5 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <button
              onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))}
              className="p-1.5 bg-white/10 hover:bg-white/15 rounded-full transition-colors"
            >
              <svg className="w-3.5 h-3.5 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>
        
        {/* Day headers */}
        <div className="grid grid-cols-7 gap-1 mb-1">
          {daysOfWeek.map(day => (
            <div key={day} className={`text-center text-zinc-500 font-medium py-1 ${compact ? 'text-[10px]' : 'text-xs'}`}>
              {day}
            </div>
          ))}
        </div>
        
        {/* Calendar days */}
        <div className="grid grid-cols-7 gap-1">
          {calendarDays.map((date, idx) => {
            if (!date) {
              return <div key={`empty-${idx}`} className="aspect-square" />
            }
            
            const isToday = date.toDateString() === today.toDateString()
            const meta = dayMeta.get(formatDateLocal(date))
            const status = meta?.status ?? 'rest'
            const workouts = meta?.workouts ?? []
            const hasWorkouts = workouts.length > 0
            
            // Get the first workout for navigation (if any)
            const firstWorkout = workouts[0]
            
            const dayContent = (
              <div
                className={`aspect-square rounded-lg flex flex-col items-center justify-center transition-all ${
                  hasWorkouts
                    ? `${getStatusColor(status)} border cursor-pointer hover:scale-105 active:scale-95`
                    : 'text-zinc-600 border border-transparent'
                } ${isToday ? 'ring-2 ring-yellow-400' : ''}`}
              >
                <span className={`${compact ? 'text-xs' : 'text-sm'} ${isToday ? (status === 'completed' ? 'font-bold' : 'text-yellow-400 font-bold') : ''}`}>
                  {date.getDate()}
                </span>
                {/* Workout indicator dot */}
                {hasWorkouts && (
                  <div className="flex gap-0.5 mt-0.5">
                    {workouts.slice(0, 3).map((w, i) => (
                      <div key={i} className={`${compact ? 'w-1 h-1' : 'w-1.5 h-1.5'} rounded-full bg-current opacity-50`} />
                    ))}
                  </div>
                )}
              </div>
            )
            
            // If has workouts, make it clickable
            if (hasWorkouts) {
              return (
                <button
                  key={date.toISOString()}
                  onClick={() => setSelectedDate(date)}
                  className="focus:outline-none"
                >
                  {dayContent}
                </button>
              )
            }
            
            return <div key={date.toISOString()}>{dayContent}</div>
          })}
        </div>
        
        {/* Legend */}
        <div className="flex flex-wrap items-center justify-center gap-4 mt-4 pt-3 border-t border-white/10 text-xs">
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-yellow-400" />
            <span className="text-zinc-400">Done</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full border border-white/25" />
            <span className="text-zinc-400">Missed</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-white/15" />
            <span className="text-zinc-400">Coming up</span>
          </div>
        </div>
      </div>

      {/* Day sheet: the same glass sheet as Past days in Nutrition. */}
      {selectedDate && (() => {
        const workouts = getWorkoutsForDate(selectedDate)
        const isDateToday = selectedDate.toDateString() === today.toDateString()
        const yesterday = new Date(today)
        yesterday.setDate(yesterday.getDate() - 1)
        const isPast = selectedDate < today && !isDateToday
        const title = isDateToday
          ? 'Today'
          : selectedDate.toDateString() === yesterday.toDateString()
            ? 'Yesterday'
            : fullDayNames[toMondayFirstIndex(selectedDate.getDay())]
        const dateLine = selectedDate.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

        return (
          <div
            className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-md flex items-end sm:items-center justify-center"
            onClick={closeDay}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${title}, ${dateLine}`}
              className="w-full sm:max-w-lg max-h-[88svh] overflow-y-auto bg-[rgba(24,24,24,0.85)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-[34px] sm:rounded-[34px] p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 mb-5">
                <div className="flex-1 min-w-0">
                  <h2 className="text-[19px] font-semibold text-white">{title}</h2>
                  <p className="text-[13px] text-zinc-400 mt-0.5">{dateLine}</p>
                </div>
                <button type="button" onClick={closeDay} aria-label="Close" className="p-2 -mr-2 text-zinc-500 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {workouts.length === 0 ? (
                <div className="rounded-3xl bg-white/[0.075] p-5 flex items-center gap-4">
                  <span className="w-11 h-11 shrink-0 rounded-full bg-white/10 text-zinc-400 flex items-center justify-center">
                    <Moon className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-[17px] font-semibold text-white">Rest day</p>
                    <p className="text-sm text-zinc-400">No workout on this day.</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {workouts.map((workout) => {
                    const workoutCompleted = isWorkoutCompleted(selectedDate, workout)
                    const isShowingDetails = showingDetailsFor === workout.workoutId
                    const dateStr = formatDateLocal(selectedDate)
                    // Completed days open the ACTUAL logged workout_id from
                    // workout_completions (not the week-computed one) so the
                    // user sees their real saved weights. Prefer the
                    // workout-specific completion so a multi-workout day
                    // resolves each card to its own log (audit fix 2026-08-26).
                    const actualCompletion =
                      completionsByDate?.[`${dateStr}:${workout.workoutId}`] ||
                      completionsByDate?.[dateStr]
                    const targetWorkoutId = workoutCompleted && actualCompletion?.workout_id
                      ? actualCompletion.workout_id
                      : workout.workoutId
                    const targetProgramId = workoutCompleted && actualCompletion?.client_program_id
                      ? actualCompletion.client_program_id
                      : workout.clientProgramId
                    const href = `/workout/${targetWorkoutId}?clientProgramId=${targetProgramId}&scheduledDate=${dateStr}`

                    return (
                      <div key={workout.workoutId} className="rounded-3xl bg-white/[0.075] p-5">
                        {workoutCompleted ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-yellow-400 text-black text-xs font-semibold px-2.5 py-1">
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                            Done
                          </span>
                        ) : isPast ? (
                          <span className="inline-flex rounded-full ring-1 ring-inset ring-white/15 text-zinc-400 text-xs font-semibold px-2.5 py-1">
                            Missed
                          </span>
                        ) : isDateToday ? (
                          <span className="inline-flex rounded-full bg-yellow-400/15 text-yellow-400 text-xs font-semibold px-2.5 py-1">
                            Today
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-white/10 text-zinc-300 text-xs font-semibold px-2.5 py-1">
                            Coming up
                          </span>
                        )}

                        <h3 className="text-[20px] font-bold tracking-tight text-white leading-snug mt-3 break-words">
                          {workout.workoutName}
                        </h3>
                        <p className="text-sm text-zinc-400 mt-1">{workout.programName}</p>

                        <div className="flex gap-2 mt-5">
                          <Link
                            href={href}
                            onClick={(e) => {
                              if (!targetWorkoutId) {
                                e.preventDefault()
                                console.error('[calendar] missing workoutId', workout)
                                return
                              }
                              closeDay()
                            }}
                            className={`flex-1 h-12 rounded-full flex items-center justify-center gap-2 font-semibold text-[15px] active:scale-[0.98] transition-transform ${
                              workoutCompleted ? 'bg-white/10 text-white' : 'bg-yellow-400 text-black'
                            }`}
                          >
                            {!workoutCompleted && <Play className="w-4 h-4" strokeWidth={2.4} />}
                            {workoutCompleted ? 'View workout' : 'Start workout'}
                          </Link>

                          {/* The log uses the ACTUAL logged workout_id so the
                              set_logs lookup finds real data; the display id
                              stays workout.workoutId so the toggle pairs with
                              this card. */}
                          {workoutCompleted && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isShowingDetails) {
                                  closeDetails()
                                  return
                                }
                                fetchWorkoutDetails(selectedDate, workout.workoutId, actualCompletion?.workout_id || workout.workoutId)
                              }}
                              className="flex-1 h-12 rounded-full bg-white/10 text-white font-semibold text-[15px] active:scale-[0.98] transition-transform"
                            >
                              {loadingDetails && isShowingDetails ? 'Loading...' : isShowingDetails ? 'Hide log' : 'View log'}
                            </button>
                          )}
                        </div>

                        {isShowingDetails && workoutDetails && (
                          <div className="mt-5 pt-4 border-t border-white/10 space-y-4">
                            {/* workout_log.trainer_id is set when the trainer
                                flow (/api/coaching/complete) wrote the row. */}
                            {workoutMeta?.trainerId && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-yellow-400/15 text-yellow-400 text-xs font-semibold px-2.5 py-1">
                                <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                Done with {workoutMeta.trainerName ? workoutMeta.trainerName.split(' ')[0] : 'your coach'}
                              </span>
                            )}
                            {workoutDetails.length === 0 ? (
                              <p className="text-zinc-400 text-sm">No sets logged.</p>
                            ) : (
                              workoutDetails.map((exercise) => (
                                <div key={exercise.id}>
                                  <p className="text-white text-[15px] font-semibold mb-2">{exercise.exerciseName}</p>
                                  <div className="space-y-1.5">
                                    {exercise.sets.map((set) => (
                                      <div key={set.setNumber} className="flex items-center gap-3 text-sm tabular-nums">
                                        <span className="w-6 h-6 rounded-full bg-white/10 text-zinc-400 text-xs font-semibold flex items-center justify-center">
                                          {set.setNumber}
                                        </span>
                                        <span className="text-white">{set.weight} kg</span>
                                        <span className="text-zinc-500">x</span>
                                        <span className="text-white">{set.reps} reps</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )
      })()}
    </>
  )
}
