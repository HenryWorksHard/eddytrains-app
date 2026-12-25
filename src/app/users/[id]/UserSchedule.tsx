'use client'

import { useEffect, useState } from 'react'
import { Calendar, ChevronLeft, ChevronRight, Loader2, Play, Dumbbell } from 'lucide-react'
import Link from 'next/link'
import { createClient } from '@/app/lib/supabase/client'
import { Empty, List, PILL, Sheet, Tag } from '@/components/admin/ui'

interface WorkoutSchedule {
  dayOfWeek: number
  workoutId: string
  workoutName: string
  programName: string
  clientProgramId: string
  weekNumber: number
}

interface WorkoutLogDetails {
  id: string | null
  workout_name: string
  completed_at: string | null
  notes: string | null
  rating: number | null
  trainer_name: string | null
  sets: {
    exercise_id?: string
    exercise_name: string
    set_number: number
    weight_kg: number | null
    reps_completed: number | null
    target_reps?: string
  }[]
  scheduled?: boolean
  workoutId?: string
  programName?: string
  preview?: {
    name: string
    sets: { set_number: number; reps: string; intensity: string }[]
  }[]
}

interface UserScheduleProps {
  userId: string
}

export default function UserSchedule({ userId }: UserScheduleProps) {
  const [loading, setLoading] = useState(true)
  const [scheduleByDay, setScheduleByDay] = useState<Record<number, WorkoutSchedule>>({})
  const [scheduleByWeekAndDay, setScheduleByWeekAndDay] = useState<Record<number, Record<number, WorkoutSchedule[]>>>({})
  const [completionsByDate, setCompletionsByDate] = useState<Record<string, string>>({})
  const [completionsByDateAndWorkout, setCompletionsByDateAndWorkout] = useState<Record<string, boolean>>({})
  const [programStartDate, setProgramStartDate] = useState<string | null>(null)
  const [maxWeek, setMaxWeek] = useState(1)
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [workoutDetails, setWorkoutDetails] = useState<WorkoutLogDetails | null>(null)
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [editedSets, setEditedSets] = useState<Map<string, { weight_kg: number | null; reps_completed: number | null }>>(new Map())
  const [savingEdits, setSavingEdits] = useState(false)
  const supabase = createClient()
  const today = new Date()
  
  const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const fullDayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  
  // Convert JS getDay() (0=Sun) to Monday-first index (0=Mon)
  const toMondayFirstIndex = (jsDay: number) => (jsDay + 6) % 7

  useEffect(() => {
    fetchScheduleData()
  }, [userId])

  const fetchScheduleData = async () => {
    setLoading(true)
    try {
      const response = await fetch(`/api/users/${userId}/schedule`)
      const data = await response.json()
      
      if (data.error) throw new Error(data.error)
      
      setScheduleByDay(data.scheduleByDay || {})
      setScheduleByWeekAndDay(data.scheduleByWeekAndDay || {})
      setCompletionsByDate(data.completionsByDate || {})
      setCompletionsByDateAndWorkout(data.completionsByDateAndWorkout || {})
      setProgramStartDate(data.programStartDate || null)
      setMaxWeek(data.maxWeek || 1)
    } catch (err) {
      console.error('Failed to fetch schedule:', err)
    } finally {
      setLoading(false)
    }
  }

  // Format date to YYYY-MM-DD in local timezone (not UTC)
  const formatDateLocal = (date: Date): string => {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  // Calculate which week a date falls into based on program start date
  const getWeekForDate = (date: Date): number => {
    if (!programStartDate) return 1
    
    const startDate = new Date(programStartDate + 'T00:00:00')
    const targetDate = new Date(date)
    targetDate.setHours(0, 0, 0, 0)
    startDate.setHours(0, 0, 0, 0)
    
    const daysSinceStart = Math.floor((targetDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
    
    if (daysSinceStart < 0) return 1 // Before program start, show week 1
    
    const weekNum = Math.floor(daysSinceStart / 7) + 1

    // Linear progression: clamp at the last week once the program ends.
    // Trainer's view of the client mirrors the client's calendar.
    return Math.min(weekNum, maxWeek)
  }

  // Get workouts for a specific date (considering week number)
  const getWorkoutsForDate = (date: Date): WorkoutSchedule[] => {
    const dayOfWeek = date.getDay()
    
    // If no program start date or no week data, use legacy flat schedule
    if (!programStartDate || Object.keys(scheduleByWeekAndDay).length === 0) {
      const legacy = scheduleByDay[dayOfWeek]
      return legacy ? [legacy] : []
    }
    
    // Check if date is before program start - no workouts (rest day)
    const startDate = new Date(programStartDate + 'T00:00:00')
    startDate.setHours(0, 0, 0, 0)
    const targetDate = new Date(date)
    targetDate.setHours(0, 0, 0, 0)
    if (targetDate < startDate) {
      return []
    }
    
    const weekNum = getWeekForDate(date)
    
    // Return workouts for this specific week+day
    // Use empty array fallback if day not defined (rest day)
    const workouts = scheduleByWeekAndDay[weekNum]?.[dayOfWeek]
    return Array.isArray(workouts) ? workouts : []
  }

  // Check if a specific workout is completed for a date.
  // Three-tier lookup (mirrors WorkoutCalendar on client side):
  //   1. date:workoutId:clientProgramId — exact
  //   2. date:workoutId                 — program-agnostic
  //   3. date                           — date-only fallback (catches completions
  //      logged against a different workout_id than this week's schedule expects)
  const isWorkoutCompleted = (date: Date, workout: WorkoutSchedule): boolean => {
    const dateStr = formatDateLocal(date)

    const keyWithProgram = `${dateStr}:${workout.workoutId}:${workout.clientProgramId}`
    if (completionsByDateAndWorkout[keyWithProgram]) return true

    const keyWithoutProgram = `${dateStr}:${workout.workoutId}`
    if (completionsByDateAndWorkout[keyWithoutProgram]) return true

    if (completionsByDateAndWorkout[dateStr]) return true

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
      programStart.setHours(0, 0, 0, 0)
      if (dateStart < programStart) {
        return 'rest'
      }
    }
    
    // Check how many workouts are completed for this date
    const completedCount = workouts.filter(w => isWorkoutCompleted(date, w)).length
    
    if (completedCount === workouts.length) {
      return 'completed'
    }
    
    if (completedCount > 0) {
      return 'partial'
    }
    
    if (dateStart < todayStart) {
      return 'skipped'
    }
    
    return 'upcoming'
  }

  // Fetch workout details for a specific date
  const fetchWorkoutDetails = async (date: Date) => {
    setLoadingDetails(true)
    setSelectedDate(date)
    
    const dateStr = formatDateLocal(date)
    const workouts = getWorkoutsForDate(date)
    const firstWorkout = workouts[0]
    
    try {
      // Use API to fetch workout details (bypasses RLS)
      const response = await fetch(`/api/coaching/details?clientId=${userId}&date=${dateStr}`)
      const data = await response.json()
      
      if (data.workoutLog) {
        setWorkoutDetails(data.workoutLog)
      } else {
        // No completion yet - show scheduled workout info with preview
        if (firstWorkout) {
          // Fetch workout preview (exercises, sets)
          const previewResponse = await fetch(`/api/coaching/preview?workoutId=${firstWorkout.workoutId}`)
          const previewData = await previewResponse.json()
          
          setWorkoutDetails({
            id: null,
            workout_name: firstWorkout.workoutName,
            completed_at: null,
            notes: null,
            rating: null,
            trainer_name: null,
            sets: [],
            scheduled: true,
            workoutId: firstWorkout.workoutId,
            programName: firstWorkout.programName,
            preview: previewData.workout?.exercises || []
          })
        } else {
          setWorkoutDetails(null)
        }
      }
    } catch (err) {
      console.error('Failed to fetch workout details:', err)
      setWorkoutDetails(null)
    } finally {
      setLoadingDetails(false)
    }
  }

  const closeModal = () => {
    setSelectedDate(null)
    setWorkoutDetails(null)
    setIsEditing(false)
    setEditedSets(new Map())
  }

  const handleEditSet = (exerciseId: string, setNumber: number, field: 'weight_kg' | 'reps_completed', value: number | null) => {
    const key = `${exerciseId}-${setNumber}`
    setEditedSets(prev => {
      const newMap = new Map(prev)
      const existing = newMap.get(key) || { weight_kg: null, reps_completed: null }
      newMap.set(key, { ...existing, [field]: value })
      return newMap
    })
  }

  const saveEdits = async () => {
    if (!workoutDetails?.id) return
    setSavingEdits(true)
    
    try {
      const setsToUpdate = workoutDetails.sets.map(set => {
        const key = `${set.exercise_id}-${set.set_number}`
        const edited = editedSets.get(key)
        return {
          exercise_id: set.exercise_id,
          set_number: set.set_number,
          weight_kg: edited?.weight_kg ?? set.weight_kg,
          reps_completed: edited?.reps_completed ?? set.reps_completed
        }
      }).filter(s => s.weight_kg !== null || s.reps_completed !== null)

      const response = await fetch('/api/coaching/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workoutLogId: workoutDetails.id,
          sets: setsToUpdate
        })
      })

      if (!response.ok) throw new Error('Failed to save')
      
      // Refresh the details
      if (selectedDate) {
        await fetchWorkoutDetails(selectedDate)
      }
      setIsEditing(false)
      setEditedSets(new Map())
    } catch (err) {
      console.error('Failed to save edits:', err)
      alert('Failed to save changes')
    } finally {
      setSavingEdits(false)
    }
  }

  // Get week dates starting from Monday
  const getWeekDates = () => {
    const startOfWeek = new Date(today)
    const dayOfWeek = today.getDay()
    // Adjust to Monday: if Sunday (0), go back 6 days; otherwise go back (day - 1) days
    const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1
    startOfWeek.setDate(today.getDate() - daysToMonday)
    
    const dates = []
    for (let i = 0; i < 7; i++) {
      const date = new Date(startOfWeek)
      date.setDate(startOfWeek.getDate() + i)
      dates.push(date)
    }
    return dates
  }

  // Get calendar days for current month
  const getCalendarDays = () => {
    const year = currentMonth.getFullYear()
    const month = currentMonth.getMonth()
    
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    
    const days: (Date | null)[] = []
    
    // Add empty slots for days before first of month (Monday-first)
    const firstDayMondayIndex = toMondayFirstIndex(firstDay.getDay())
    for (let i = 0; i < firstDayMondayIndex; i++) {
      days.push(null)
    }
    
    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push(new Date(year, month, d))
    }
    
    return days
  }

  // The client's own calendar, with missed days in red: that's what a coach looks for.
  const getCellStyle = (status: string, hasWorkouts: boolean, isToday: boolean) => {
    const scheduled = hasWorkouts && status !== 'rest'
    const done = scheduled && status === 'completed'
    const missed = scheduled && status === 'skipped'
    const bg = !scheduled ? '' : done ? 'bg-yellow-400' : missed ? 'bg-red-500/15' : 'bg-white/10'
    const text = done ? 'text-black font-semibold' : isToday ? 'text-yellow-400 font-bold' : !scheduled ? 'text-zinc-500' : missed ? 'text-red-300' : 'text-white'
    return `${bg} ${text} ${isToday ? 'ring-2 ring-inset ring-yellow-400' : ''}`
  }

  if (loading) {
    return (
      <div className="card p-6">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-yellow-400" />
        </div>
      </div>
    )
  }

  const calendarDays = getCalendarDays()
  const hasSchedule = Object.keys(scheduleByDay).length > 0 || Object.keys(scheduleByWeekAndDay).length > 0

  if (!hasSchedule) {
    return <Empty icon={<Calendar className="w-6 h-6" />} title="Nothing scheduled" detail="Give them a program with training days to see their calendar." />
  }

  // Get current week number for display
  const currentWeekNum = getWeekForDate(today)
  const dayName = (date: Date) => date.toLocaleDateString(undefined, { weekday: 'long' })

  return (
    <div className="space-y-7">
      <section>
        <div className="flex items-center justify-between px-1 mb-3">
          <h2 className="text-[17px] font-semibold text-white">This week</h2>
          {maxWeek > 1 && <span className="text-sm text-zinc-400">Week {currentWeekNum} of {maxWeek}</span>}
        </div>
        <List>
          {getWeekDates().map((date) => {
            const isToday = date.toDateString() === today.toDateString()
            const workouts = getWorkoutsForDate(date)
            const status = getDateStatus(date)
            const next = isToday ? workouts.find((w) => !isWorkoutCompleted(date, w)) : undefined
            return (
              <div key={date.toISOString()} className="flex items-center gap-3 pr-4">
                <button
                  type="button"
                  disabled={workouts.length === 0}
                  onClick={() => fetchWorkoutDetails(date)}
                  className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-3.5 text-left enabled:active:opacity-70 transition-opacity"
                >
                  <span className="w-[92px] shrink-0">
                    <span className={`block text-[15px] font-medium ${isToday ? 'text-yellow-400' : 'text-white'}`}>{isToday ? 'Today' : dayName(date)}</span>
                    <span className="block text-[13px] text-zinc-500">{date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    {workouts.length === 0 ? (
                      <span className="text-[15px] text-zinc-500">Rest day</span>
                    ) : (
                      <>
                        <span className="block text-[15px] font-medium text-white break-words">{workouts.map((w) => w.workoutName).join(', ')}</span>
                        <span className="block text-[13px] text-zinc-500 truncate">{workouts[0].programName}</span>
                      </>
                    )}
                  </span>
                </button>
                {next ? (
                  <Link href={`/users/${userId}/coach/${next.workoutId}`} className={PILL}>
                    <Play className="w-4 h-4" />
                    Coach
                  </Link>
                ) : workouts.length > 0 && status === 'completed' ? (
                  <Tag tone="yellow">Done</Tag>
                ) : workouts.length > 0 && status === 'partial' ? (
                  <Tag>Part done</Tag>
                ) : workouts.length > 0 && status === 'skipped' ? (
                  <Tag tone="red">Missed</Tag>
                ) : null}
              </div>
            )
          })}
        </List>
      </section>

      <section>
        <div className="flex items-center justify-between px-1 mb-3">
          <h2 className="text-[17px] font-semibold text-white">{currentMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
          <div className="flex gap-2">
            <button type="button" aria-label="Previous month" onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))} className="w-9 h-9 rounded-full bg-white/10 text-zinc-300 flex items-center justify-center active:scale-95 transition-transform">
              <ChevronLeft className="w-[18px] h-[18px]" />
            </button>
            <button type="button" aria-label="Next month" onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))} className="w-9 h-9 rounded-full bg-white/10 text-zinc-300 flex items-center justify-center active:scale-95 transition-transform">
              <ChevronRight className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
        <div className="rounded-3xl bg-white/[0.075] p-4 max-w-xl">
          <div className="grid grid-cols-7 gap-1 mb-1">
            {daysOfWeek.map((day) => (
              <div key={day} className="text-center text-zinc-500 text-[12.5px] font-medium py-1.5">{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((date, idx) => {
              if (!date) return <div key={`empty-${idx}`} className="aspect-square" />
              const isToday = date.toDateString() === today.toDateString()
              const status = getDateStatus(date)
              const hasWorkouts = getWorkoutsForDate(date).length > 0
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  disabled={!hasWorkouts}
                  onClick={() => fetchWorkoutDetails(date)}
                  aria-label={date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}
                  className={`relative aspect-square rounded-full flex items-center justify-center text-[14px] tabular-nums transition-transform enabled:active:scale-95 ${getCellStyle(status, hasWorkouts, isToday)}`}
                >
                  {date.getDate()}
                  {/* Some of the day's workouts done, not all */}
                  {hasWorkouts && status === 'partial' && <span className="absolute bottom-1 w-1 h-1 rounded-full bg-yellow-400" />}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 mt-4 pt-4 border-t border-white/10">
            {[
              ['bg-yellow-400', 'Done'],
              ['bg-red-500/40', 'Missed'],
              ['bg-white/20', 'Coming up'],
              ['ring-2 ring-inset ring-yellow-400', 'Today'],
            ].map(([dot, label]) => (
              <span key={label} className="flex items-center gap-1.5 text-zinc-400 text-[13px]">
                <span className={`w-2.5 h-2.5 rounded-full ${dot}`} />
                {label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Workout Details Modal */}
      <Sheet
        open={!!selectedDate}
        onClose={closeModal}
        title={selectedDate ? selectedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) : ''}
      >
        {workoutDetails && <p className="text-[15px] text-zinc-400 px-1 -mt-3 mb-4">{workoutDetails.workout_name}</p>}
              {loadingDetails ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-yellow-400" />
                </div>
              ) : workoutDetails ? (
                <div className="space-y-4">
                  {/* Meta info */}
                  <div className="flex flex-wrap gap-3 text-sm">
                    {workoutDetails.trainer_name && (
                      <span className="px-2 py-1 bg-yellow-400/20 text-yellow-400 rounded">
                        Coach: {workoutDetails.trainer_name}
                      </span>
                    )}
                    {workoutDetails.rating && (
                      <span className="px-2 py-1 bg-yellow-500/20 text-yellow-400 rounded">
                        {'★'.repeat(workoutDetails.rating)}
                      </span>
                    )}
                  </div>

                  {/* Notes */}
                  {workoutDetails.notes && (
                    <div className="p-3 bg-zinc-800/50 rounded-xl">
                      <p className="text-sm text-zinc-400">{workoutDetails.notes}</p>
                    </div>
                  )}

                  {/* Edit button */}
                  {workoutDetails.id && !workoutDetails.scheduled && (
                    <div className="flex justify-end">
                      {isEditing ? (
                        <div className="flex gap-2">
                          <button
                            onClick={() => { setIsEditing(false); setEditedSets(new Map()) }}
                            className="px-3 py-1 text-sm text-zinc-400 hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={saveEdits}
                            disabled={savingEdits}
                            className="px-3 py-1 text-sm bg-yellow-400 hover:bg-yellow-500 text-black font-medium rounded-lg disabled:opacity-50"
                          >
                            {savingEdits ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setIsEditing(true)}
                          className="px-3 py-1 text-sm text-yellow-400 hover:text-yellow-300"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  )}

                  {/* Exercises and sets */}
                  {(() => {
                    // Group sets by exercise
                    const exerciseGroups = workoutDetails.sets.reduce((acc, set) => {
                      if (!acc[set.exercise_name]) acc[set.exercise_name] = []
                      acc[set.exercise_name].push(set)
                      return acc
                    }, {} as Record<string, typeof workoutDetails.sets>)

                    return Object.entries(exerciseGroups).map(([exerciseName, sets]) => (
                      <div key={exerciseName} className="bg-zinc-800/30 rounded-xl p-3">
                        <div className="flex items-center gap-2 mb-2">
                          <Dumbbell className="w-4 h-4 text-yellow-400" />
                          <h4 className="font-medium text-white">{exerciseName}</h4>
                        </div>
                        <div className="space-y-2">
                          {sets.map(set => {
                            const key = `${set.exercise_id}-${set.set_number}`
                            const edited = editedSets.get(key)
                            const currentWeight = edited?.weight_kg ?? set.weight_kg
                            const currentReps = edited?.reps_completed ?? set.reps_completed
                            
                            return (
                              <div key={set.set_number} className="flex items-center justify-between text-sm">
                                <span className="text-zinc-500">Set {set.set_number}</span>
                                {isEditing ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      step="0.5"
                                      value={currentWeight ?? ''}
                                      onChange={(e) => handleEditSet(set.exercise_id!, set.set_number, 'weight_kg', e.target.value ? parseFloat(e.target.value) : null)}
                                      className="w-16 px-2 py-1 bg-zinc-700 border border-zinc-600 rounded text-white text-center text-sm"
                                      placeholder="kg"
                                    />
                                    <span className="text-zinc-500">×</span>
                                    <input
                                      type="number"
                                      value={currentReps ?? ''}
                                      onChange={(e) => handleEditSet(set.exercise_id!, set.set_number, 'reps_completed', e.target.value ? parseInt(e.target.value) : null)}
                                      className="w-14 px-2 py-1 bg-zinc-700 border border-zinc-600 rounded text-white text-center text-sm"
                                      placeholder="reps"
                                    />
                                  </div>
                                ) : (
                                  <span className="text-white font-medium">
                                    {set.weight_kg !== null ? `${set.weight_kg}kg` : '—'} × {set.reps_completed ?? '—'}
                                  </span>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ))
                  })()}

                  {workoutDetails.sets.length === 0 && !workoutDetails.scheduled && (
                    <p className="text-zinc-500 text-center py-4">No set data recorded</p>
                  )}

                  {/* Show workout preview and coaching button for scheduled workouts */}
                  {workoutDetails.scheduled && workoutDetails.workoutId && (
                    <div className="space-y-4">
                      {workoutDetails.programName && (
                        <p className="text-zinc-500 text-sm text-center">{workoutDetails.programName}</p>
                      )}
                      
                      {/* Workout Preview - show exercises and sets */}
                      {workoutDetails.preview && workoutDetails.preview.length > 0 && (
                        <div className="space-y-3">
                          {workoutDetails.preview.map((exercise, idx) => (
                            <div key={idx} className="bg-zinc-800/30 rounded-xl p-3">
                              <div className="flex items-center gap-2 mb-2">
                                <Dumbbell className="w-4 h-4 text-yellow-400" />
                                <h4 className="font-medium text-white">{exercise.name}</h4>
                              </div>
                              <div className="text-sm text-zinc-400">
                                {exercise.sets.length} sets × {exercise.sets[0]?.reps || '—'} reps
                                {exercise.sets[0]?.intensity && ` @ ${exercise.sets[0].intensity}`}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Show Start Coaching Session ONLY on today */}
                      {selectedDate && (() => {
                        const todayStart = new Date()
                        todayStart.setHours(0, 0, 0, 0)
                        const todayEnd = new Date()
                        todayEnd.setHours(23, 59, 59, 999)
                        const isToday = selectedDate >= todayStart && selectedDate <= todayEnd
                        const isPast = selectedDate < todayStart
                        
                        if (isToday) {
                          return (
                            <div className="text-center pt-2">
                              <Link
                                href={`/users/${userId}/coach/${workoutDetails.workoutId}`}
                                className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-400 hover:bg-yellow-500 text-black font-bold rounded-xl transition-colors"
                              >
                                <Play className="w-4 h-4" />
                                Start Coaching Session
                              </Link>
                            </div>
                          )
                        } else if (isPast) {
                          return (
                            <p className="text-zinc-500 text-sm text-center pt-2">This workout was not completed</p>
                          )
                        } else {
                          return (
                            <p className="text-zinc-500 text-sm text-center pt-2">Scheduled for {selectedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
                          )
                        }
                      })()}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8">
                  <Dumbbell className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
                  <p className="text-zinc-400">No workout data found for this date</p>
                </div>
              )}
      </Sheet>
    </div>
  )
}
