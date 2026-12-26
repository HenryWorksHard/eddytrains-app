'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react'
import { daysBetween, formatDateToString, longDay } from '../lib/dateUtils'
import { notStarted } from '../lib/entitlements'

interface ProgramWorkout {
  id: string
  name: string
  day_of_week: number | null
  order_index: number
  program_id: string
  finisher?: {
    id: string
    name: string
  } | null
}

interface ClientProgram {
  id: string
  program_id: string
  start_date: string
  end_date: string | null
  duration_weeks: number
  phase_name: string | null
  is_active: boolean
  source?: string | null
  program: {
    id: string
    name: string
    description?: string
    emoji?: string
    category?: string
  } | null
}

interface ProgramsClientProps {
  clientPrograms: ClientProgram[]
  programWorkoutsMap: Record<string, ProgramWorkout[]>
}

const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayAbbrev = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

export default function ProgramsClient({ clientPrograms, programWorkoutsMap }: ProgramsClientProps) {
  const [expandedPrograms, setExpandedPrograms] = useState<Set<string>>(new Set())
  const today = formatDateToString(new Date())

  const toggleProgram = (programId: string) => {
    const newExpanded = new Set(expandedPrograms)
    if (newExpanded.has(programId)) {
      newExpanded.delete(programId)
    } else {
      newExpanded.add(programId)
    }
    setExpandedPrograms(newExpanded)
  }

  const getProgress = (cp: ClientProgram) => {
    if (!cp.end_date) return null

    // Whole days on the phone's own calendar, counting today, so a week turns
    // over at midnight as it does on Home. Counting hours from UTC midnight
    // left Monday morning in last week until about 10:30am in Adelaide.
    const totalDays = daysBetween(cp.start_date, cp.end_date) + 1
    const day = Math.max(1, daysBetween(cp.start_date, today) + 1)
    const totalWeeks = cp.duration_weeks || Math.ceil(totalDays / 7)

    return {
      week: Math.min(Math.ceil(day / 7), totalWeeks),
      totalWeeks,
      percentage: Math.min(Math.round((day / totalDays) * 100), 100),
    }
  }

  return (
    <div className="space-y-4">
      {clientPrograms.map((cp) => {
        const prog = cp.program
        // Bought, and week one is still to come: say when, and count nothing.
        const waiting = notStarted(cp, today)
        const cpProgress = waiting ? null : getProgress(cp)
        const cpWorkouts = programWorkoutsMap[cp.program_id] || []
        const isExpanded = expandedPrograms.has(cp.id)
        
        return (
          <div key={cp.id} className="space-y-3">
            {/* Program card, tap to show its workouts */}
            <button
              onClick={() => toggleProgram(cp.id)}
              aria-expanded={isExpanded}
              className="w-full text-left rounded-3xl bg-white/[0.075] p-5 active:scale-[0.99] transition-transform"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-white/10 rounded-full flex items-center justify-center text-lg font-bold text-yellow-400 shrink-0">
                  {prog?.category?.charAt(0).toUpperCase() || 'P'}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5 text-[13px]">
                    <span className="font-semibold text-yellow-400">{waiting ? `Starts ${longDay(cp.start_date)}` : 'Active'}</span>
                    {cpProgress && (
                      <span className="text-zinc-500 tabular-nums">
                        Week {cpProgress.week}/{cpProgress.totalWeeks}
                      </span>
                    )}
                  </div>
                  <h3 className="font-semibold text-white text-[17px] leading-snug break-words">{prog?.name || 'Program'}</h3>
                  {cp.phase_name && (
                    <p className="text-zinc-400 text-sm mt-0.5">{cp.phase_name}</p>
                  )}
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-zinc-500 text-[13px]">{cpWorkouts.length} workouts</span>
                    {prog?.category && (
                      <span className="h-6 px-2.5 inline-flex items-center rounded-full bg-white/10 text-zinc-300 text-[12.5px] capitalize">
                        {prog.category}
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 mt-1">
                  {isExpanded ? (
                    <ChevronUp className="w-5 h-5 text-zinc-400" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-zinc-500" />
                  )}
                </div>
              </div>
              
              {/* Progress bar */}
              {cpProgress && (
                <div className="mt-4">
                  <div className="h-[5px] bg-white/10 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-yellow-400 rounded-full transition-all duration-500"
                      style={{ width: `${cpProgress.percentage}%` }}
                    />
                  </div>
                </div>
              )}
            </button>

            {/* Workouts List - Expandable, Grouped by Day */}
            {isExpanded && cpWorkouts.length > 0 && (() => {
              // Group workouts by day
              const groupedByDay: { day: number | null; dayName: string; workouts: typeof cpWorkouts }[] = []
              const dayMap = new Map<number | null, typeof cpWorkouts>()
              
              cpWorkouts.forEach(w => {
                const existing = dayMap.get(w.day_of_week)
                if (existing) {
                  existing.push(w)
                } else {
                  dayMap.set(w.day_of_week, [w])
                }
              })

              // Sort: Monday-Sunday (1-6,0), then unassigned (null) at bottom
              const sortedDays = Array.from(dayMap.keys()).sort((a, b) => {
                if (a === null) return 1
                if (b === null) return -1
                // Convert to Monday-first index: Mon=0, Tue=1, ... Sun=6
                const aIndex = a === 0 ? 6 : a - 1
                const bIndex = b === 0 ? 6 : b - 1
                return aIndex - bIndex
              })

              sortedDays.forEach(day => {
                groupedByDay.push({
                  day,
                  dayName: day === null ? 'Unassigned' : daysOfWeek[day],
                  workouts: dayMap.get(day) || []
                })
              })

              return (
                <div className="space-y-5 pt-1 animate-fade-in">
                  {groupedByDay.map((group) => (
                    <div key={group.dayName} className="space-y-2">
                      {/* Day header */}
                      <div className="flex items-center gap-3 px-1">
                        <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                          <span className={`font-semibold text-[13px] ${
                            group.day !== null ? 'text-yellow-400' : 'text-zinc-400'
                          }`}>
                            {group.day !== null ? dayAbbrev[group.day] : '?'}
                          </span>
                        </div>
                        <div>
                          <p className="text-white font-semibold text-[15px]">{group.dayName}</p>
                          <p className="text-zinc-500 text-[13px]">{group.workouts.length} workout{group.workouts.length !== 1 ? 's' : ''}</p>
                        </div>
                      </div>

                      {/* Workouts for this day */}
                      <div className="space-y-2">
                        {group.workouts.map((workout) => (
                          <div key={workout.id} className="space-y-2">
                            {/* Main workout */}
                            <Link
                              href={`/workout/${workout.id}?clientProgramId=${cp.id}`}
                              className="flex items-center gap-3 rounded-2xl bg-white/[0.075] px-4 py-3.5 active:scale-[0.99] transition-transform touch-feedback"
                            >
                              <p className="flex-1 min-w-0 text-white text-[15px] font-medium break-words">{workout.name}</p>
                              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                            </Link>
                            
                            {/* Finisher sub-workout (nested) */}
                            {workout.finisher && (
                              <Link
                                href={`/workout/${workout.finisher.id}?clientProgramId=${cp.id}`}
                                className="ml-4 flex items-center gap-3 rounded-2xl bg-white/[0.075] px-4 py-3 active:scale-[0.99] transition-transform touch-feedback"
                              >
                                <span className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center shrink-0 text-[12.5px] font-bold text-zinc-300">
                                  F
                                </span>
                                <p className="flex-1 min-w-0 text-zinc-300 text-sm font-medium break-words">{workout.finisher.name}</p>
                                <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                              </Link>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })()}
          </div>
        )
      })}
    </div>
  )
}
