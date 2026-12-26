'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, CircleCheck, Play } from 'lucide-react'
import { createClient } from '../lib/supabase/client'
import { SlideOutMenu, HamburgerButton } from '../components/SlideOutMenu'
import ProgramStarting from '../components/ProgramStarting'

interface WorkoutSchedule {
  dayOfWeek: number
  workoutId: string
  workoutName: string
  programName: string
  programCategory: string
  clientProgramId: string
  weekNumber?: number
}

interface UpcomingProgram {
  id: string
  programId: string
  programName: string
  programCategory: string
  startDate: string
  endDate: string | null
  phaseName: string | null
}

interface ScheduleClientProps {
  scheduleByDay: Record<number, WorkoutSchedule[]>
  scheduleByWeekAndDay?: Record<number, Record<number, WorkoutSchedule[]>>
  completedWorkouts: Record<string, boolean>
  upcomingPrograms: UpcomingProgram[]
  programStartDate?: string
  /** clientProgramId to start date, for bought programs only. */
  boughtStarts?: Record<string, string>
  maxWeek?: number
}

export default function ScheduleClient({ scheduleByDay, scheduleByWeekAndDay, completedWorkouts, upcomingPrograms, programStartDate, boughtStarts, maxWeek = 1 }: ScheduleClientProps) {
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  const [today, setToday] = useState(new Date())
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const [menuOpen, setMenuOpen] = useState(false)
  const supabase = createClient()
  
  // Navigate to log page with selected date
  const goToLogDate = (date: Date) => {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    router.push(`/log?date=${year}-${month}-${day}`)
  }

  const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const fullDayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  
  // Convert JS getDay() (0=Sun) to Monday-first index (0=Mon)
  const toMondayFirstIndex = (jsDay: number) => (jsDay + 6) % 7

  useEffect(() => {
    setMounted(true)
    setToday(new Date())
    setCurrentMonth(new Date())
  }, [])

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
    
    const startDate = new Date(programStartDate)
    startDate.setHours(0, 0, 0, 0)
    const targetDate = new Date(date)
    targetDate.setHours(0, 0, 0, 0)
    
    const daysSinceStart = Math.floor((targetDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
    
    if (daysSinceStart < 0) return 1 // Before program start, show week 1
    
    const weekNum = Math.floor(daysSinceStart / 7) + 1
    return Math.min(weekNum, maxWeek) // Cap at max week
  }

  // Get workouts for a specific date. A bought program has no training days
  // before it starts; one they did early still shows.
  const getWorkoutsForDate = (date: Date): WorkoutSchedule[] => {
    const key = formatDateLocal(date)
    return scheduledOn(date).filter((w) => {
      const start = boughtStarts?.[w.clientProgramId]
      return !start || key >= start || completedWorkouts[`${key}:${w.workoutId}`] === true
    })
  }

  // What the program's week has on this day of the week.
  const scheduledOn = (date: Date): WorkoutSchedule[] => {
    const weekNum = getWeekForDate(date)
    const dayOfWeek = date.getDay()
    
    // Return workouts for specific week+day
    // Do NOT fallback to other weeks - if no workouts, it's a rest day
    if (scheduleByWeekAndDay?.[weekNum]?.[dayOfWeek] !== undefined) {
      return scheduleByWeekAndDay[weekNum][dayOfWeek]
    }
    
    // Only use legacy scheduleByDay if no week data exists at all
    if (!scheduleByWeekAndDay || Object.keys(scheduleByWeekAndDay).length === 0) {
      return scheduleByDay[dayOfWeek] || []
    }
    
    // No workouts for this week+day = rest day
    return []
  }

  // Check if a specific workout is completed for a date
  // Uses same matching logic as WorkoutCalendar for consistency
  const isWorkoutCompleted = (date: Date, workout: WorkoutSchedule): boolean => {
    const dateStr = formatDateLocal(date)
    // Check multiple key formats for compatibility:
    // 1. Exact match with program ID
    const keyWithProgram = `${dateStr}:${workout.workoutId}:${workout.clientProgramId}`
    if (completedWorkouts[keyWithProgram] === true) return true
    // 2. Match without program ID (old completions)
    const keyWithoutProgram = `${dateStr}:${workout.workoutId}`
    if (completedWorkouts[keyWithoutProgram] === true) return true
    // 3. Any completion on that date (handles program changes)
    const keyDateOnly = `${dateStr}:any`
    return completedWorkouts[keyDateOnly] === true
  }

  // Get status for a specific date (overall - for calendar view)
  const getDateStatus = (date: Date): 'completed' | 'partial' | 'skipped' | 'upcoming' | 'rest' => {
    const dateStr = formatDateLocal(date)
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

  // Get week dates starting from current week's Monday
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
    
    // Add all days in month
    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push(new Date(year, month, d))
    }
    
    return days
  }

  const weekDates = getWeekDates()
  // By the phone's date: the server's is still yesterday in the morning here.
  const upcoming = upcomingPrograms.filter((p) => p.startDate > formatDateLocal(today))
  const calendarDays = getCalendarDays()
  // Bought and not begun, with nothing else on this week: say when at the top,
  // rather than leave seven rest days to explain themselves.
  const soon = upcoming.find((p) => boughtStarts?.[p.id])
  const emptyWeek = weekDates.every((d) => getWorkoutsForDate(d).length === 0)

  // Calendar cell look for each status. One accent: yellow for done and
  // today, plain white/zinc for everything else.
  const getCellStyle = (status: string, hasWorkouts: boolean, isToday: boolean) => {
    const scheduled = hasWorkouts && status !== 'rest'
    const done = scheduled && status === 'completed'
    const bg = !scheduled ? '' : done ? 'bg-yellow-400' : status === 'skipped' ? 'bg-white/[0.04]' : 'bg-white/10'
    const text = done
      ? 'text-black font-semibold'
      : isToday
        ? 'text-yellow-400 font-bold'
        : !scheduled
          ? 'text-zinc-500'
          : status === 'skipped'
            ? 'text-zinc-600'
            : 'text-white'
    const ring = isToday ? 'ring-2 ring-inset ring-yellow-400' : ''
    return `${bg} ${text} ${ring}`
  }

  if (!mounted) {
    return <div className="px-4 pt-16"><div className="h-64 bg-white/[0.075] rounded-3xl animate-pulse" /></div>
  }

  return (
    <>
      {/* Slide Out Menu */}
      <SlideOutMenu isOpen={menuOpen} onClose={() => setMenuOpen(false)} />

      {/* The menu button floats over the page with no bar behind it, as on Home */}
      <div className="fixed left-4 z-30 float-top">
        <HamburgerButton onClick={() => setMenuOpen(true)} />
      </div>

      <main className="px-4 pt-2 pb-4">
        <div className="h-10 lg:h-5" />
        <header className="px-1 pt-2">
          <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight">Schedule</h1>
        </header>

        {soon && emptyWeek && (
          <div className="mt-5">
            <ProgramStarting starting={{ name: soon.programName, start_date: soon.startDate, first: null }} today={formatDateLocal(today)} small />
          </div>
        )}

        {/* Weekly schedule */}
        <section className="mt-7">
          <h2 className="text-[17px] font-semibold text-white px-1 mb-3">This week</h2>
          <div className="space-y-2.5">
            {weekDates.map((date, idx) => {
              const isToday = date.toDateString() === today.toDateString()
              const dayOfWeek = date.getDay()
              const dayIndex = toMondayFirstIndex(dayOfWeek) // 0=Mon for display
              const workouts = getWorkoutsForDate(date)
              const hasWorkouts = workouts.length > 0
              const status = getDateStatus(date)
              const missed = hasWorkouts && status === 'skipped'
              
              return (
                <div 
                  key={idx}
                  className={`rounded-3xl bg-white/[0.075] p-4 flex gap-4 ${
                    isToday ? 'ring-2 ring-inset ring-yellow-400' : ''
                  } ${missed ? 'opacity-50' : ''}`}
                >
                  <div className="w-[92px] shrink-0">
                    <p className="text-[15px] font-semibold text-white leading-snug">
                      {fullDayNames[dayIndex]}
                    </p>
                    <p className="text-[13px] text-zinc-500">
                      {date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </p>
                    {isToday && (
                      <p className="text-[13px] font-semibold text-yellow-400">Today</p>
                    )}
                    {missed && (
                      <p className="text-[13px] text-zinc-500">Missed</p>
                    )}
                  </div>
                  
                  {hasWorkouts ? (
                    <div className="flex-1 min-w-0 space-y-3">
                      {workouts.map((workout) => {
                        const workoutCompleted = isWorkoutCompleted(date, workout)
                        const details = (
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start gap-2">
                              {workoutCompleted && (
                                <CircleCheck className="w-[18px] h-[18px] text-yellow-400 shrink-0 mt-px" />
                              )}
                              <p className={`text-[15px] font-medium leading-snug line-clamp-2 break-words ${
                                workoutCompleted ? 'text-zinc-400' : 'text-white'
                              }`}>
                                {workout.workoutName}
                              </p>
                            </div>
                            <p className={`text-[13px] text-zinc-500 mt-0.5 truncate ${workoutCompleted ? 'pl-[26px]' : ''}`}>
                              {workout.programName}
                            </p>
                          </div>
                        )
                        // Today's workouts still to do open the workout, as the
                        // start button did. Everything else is just shown.
                        if (isToday && !workoutCompleted) {
                          return (
                            <Link
                              key={workout.workoutId}
                              href={`/workout/${workout.workoutId}?clientProgramId=${workout.clientProgramId}&scheduledDate=${formatDateLocal(date)}`}
                              aria-label={`Start ${workout.workoutName}`}
                              className="flex items-center gap-3 active:opacity-70 transition-opacity"
                            >
                              {details}
                              <span className="w-9 h-9 rounded-full bg-yellow-400 text-black flex items-center justify-center shrink-0">
                                <Play className="w-4 h-4" strokeWidth={2.4} />
                              </span>
                            </Link>
                          )
                        }
                        return (
                          <div key={workout.workoutId} className="flex items-center gap-3">
                            {details}
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="flex-1 text-[15px] text-zinc-500">Rest day</p>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        {/* Monthly calendar */}
        <section className="mt-9">
          <div className="flex items-center justify-between px-1 mb-3">
            <h2 className="text-[17px] font-semibold text-white">
              {currentMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </h2>
            <div className="flex gap-2">
              <button
                onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))}
                aria-label="Previous month"
                className="w-9 h-9 rounded-full bg-white/10 text-zinc-300 flex items-center justify-center active:scale-95 transition-transform"
              >
                <ChevronLeft className="w-[18px] h-[18px]" />
              </button>
              <button
                onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))}
                aria-label="Next month"
                className="w-9 h-9 rounded-full bg-white/10 text-zinc-300 flex items-center justify-center active:scale-95 transition-transform"
              >
                <ChevronRight className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
          
          {/* Calendar grid */}
          <div className="rounded-3xl bg-white/[0.075] p-4">
            {/* Day headers */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {daysOfWeek.map(day => (
                <div key={day} className="text-center text-zinc-500 text-[12.5px] font-medium py-1.5">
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
                const status = getDateStatus(date)
                const workouts = getWorkoutsForDate(date)
                const hasWorkouts = workouts.length > 0
                
                return (
                  <button
                    key={date.toISOString()}
                    onClick={() => goToLogDate(date)}
                    aria-label={date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
                    className={`relative aspect-square rounded-full flex items-center justify-center text-[14px] tabular-nums transition-transform active:scale-95 ${getCellStyle(status, hasWorkouts, isToday)}`}
                  >
                    {date.getDate()}
                    {/* Some of the day's workouts done, not all */}
                    {hasWorkouts && status === 'partial' && (
                      <span className="absolute bottom-1 w-1 h-1 rounded-full bg-yellow-400" />
                    )}
                  </button>
                )
              })}
            </div>
            
            {/* Legend */}
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 mt-4 pt-4 border-t border-white/10">
              <div className="flex items-center gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full bg-yellow-400" />
                <span className="text-zinc-400 text-[13px]">Complete</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
                <span className="text-zinc-400 text-[13px]">Missed</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full ring-1 ring-inset ring-zinc-600" />
                <span className="text-zinc-400 text-[13px]">Rest</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full ring-2 ring-inset ring-yellow-400" />
                <span className="text-zinc-400 text-[13px]">Today</span>
              </div>
            </div>
          </div>
        </section>

        {/* Upcoming programs */}
        {upcoming.length > 0 && (
          <section className="mt-9">
            <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Upcoming programs</h2>
            <div className="space-y-2.5">
              {upcoming.map((program) => (
                <div 
                  key={program.id}
                  className="rounded-3xl bg-white/[0.075] p-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center text-sm font-bold text-yellow-400 shrink-0">
                      {program.programCategory === 'strength' ? 'S' :
                       program.programCategory === 'cardio' ? 'C' :
                       program.programCategory === 'hyrox' ? 'H' : 'HY'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-[15px] font-medium break-words">{program.programName}</p>
                      {program.phaseName && (
                        <p className="text-zinc-400 text-sm">{program.phaseName}</p>
                      )}
                      <p className="text-zinc-500 text-[13px] mt-0.5">
                        Starts {new Date(program.startDate).toLocaleDateString('en-AU', { 
                          weekday: 'short', day: 'numeric', month: 'short' 
                        })}
                        {program.endDate && `, ends ${new Date(program.endDate).toLocaleDateString('en-AU', { 
                          day: 'numeric', month: 'short' 
                        })}`}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

    </>
  )
}
