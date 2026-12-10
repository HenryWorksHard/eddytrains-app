'use client'

import { useState, useSyncExternalStore, type ReactNode } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Camera, Check, ChevronRight, CircleCheck, Flame, Moon, Play, Target, Utensils } from 'lucide-react'
import { apiFetch } from '@/app/lib/api'
import LinkPendingLoader from '@/components/LinkPendingLoader'
import { SlideOutMenu, HamburgerButton } from '../components/SlideOutMenu'
import WorkoutCalendar from '../components/WorkoutCalendar'

interface Workout {
  workoutId: string
  workoutName: string
  programName: string
  programCategory: string
  clientProgramId: string
  exerciseCount: number
}

interface WorkoutSchedule {
  dayOfWeek: number
  workoutId: string
  workoutName: string
  programName: string
  programCategory: string
  clientProgramId: string
}

interface DashboardClientProps {
  firstName: string
  workoutsByDay: Record<number, Workout[]>
  programCount: number
  completedWorkouts: string[] // Array of "workoutId:clientProgramId" strings
  scheduleByDay: Record<number, WorkoutSchedule[]>
  scheduleByWeekAndDay?: Record<number, Record<number, WorkoutSchedule[]>>
  calendarCompletions: Record<string, boolean>
  completionsByDate?: Record<string, { workout_id: string; client_program_id: string | null; workout_log_id: string | null }>
  programStartDate?: string
  maxWeek?: number
  programWeekMeta?: Record<string, { startDate: string | null; maxWeek: number }>
  streak?: number
  longestStreak?: number
  lastProgressPhotoDate?: string | null
}

type GoalSummary = {
  id: string
  title: string
  kind: 'lift' | 'workouts' | 'body_weight' | 'custom'
  target_value: number | null
  current_value: number
  achieved: boolean
}
const goalsFetcher = (url: string): Promise<{ goals: GoalSummary[] }> =>
  fetch(url).then((r) => r.json())

// Today's meal log and target, for the calories tile. Clients without
// nutrition access get a 403 here, and the tile just doesn't show.
type MealDay = { target: { calories: number } | null; logs: { calories: number }[] }
const mealDayFetcher = async (url: string): Promise<MealDay | null> => {
  const res = await apiFetch(url)
  if (!res.ok || res.redirected) return null
  const data = await res.json().catch(() => null)
  return data && Array.isArray(data.logs) ? (data as MealDay) : null
}

/** YYYY-MM-DD in the device's own timezone. */
const noopSubscribe = () => () => {}

function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 17) return 'Good afternoon'
  if (hour >= 17 && hour < 21) return 'Good evening'
  return 'Good night'
}

function dayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// Small tile on the home screen. One look for every tile: a dark card, no
// border, with an icon or ring on the left.
function Tile({
  href,
  title,
  subtitle,
  leading,
  ariaLabel,
}: {
  href: string
  title: string
  subtitle: string
  leading: React.ReactNode
  ariaLabel?: string
}) {
  return (
    <Link
      href={href}
      aria-label={ariaLabel || title}
      className="flex items-center gap-3 p-4 rounded-3xl bg-white/[0.075] active:scale-[0.98] transition-transform min-w-0"
    >
      {leading}
      <div className="min-w-0">
        <p className={`text-white leading-tight line-clamp-2 break-words ${/^[\d,]/.test(title) ? 'text-[17px] font-bold tabular-nums' : 'text-[15px] font-semibold'}`}>{title}</p>
        <p className="text-[13px] text-zinc-400 mt-0.5 leading-snug">{subtitle}</p>
      </div>
    </Link>
  )
}

function IconBubble({ children }: { children: React.ReactNode }) {
  return (
    <span className="w-12 h-12 shrink-0 rounded-full bg-white/10 flex items-center justify-center text-yellow-400">
      {children}
    </span>
  )
}

// A progress ring with an icon in the middle, so it's clear at a glance what
// the ring is counting (food on the calories tile, the goal on the goal tile).
function Ring({ percent, size = 48, stroke = 5, icon }: { percent: number; size?: number; stroke?: number; icon?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, percent))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={stroke} />
        {p > 0 && <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#facc15"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(c * p) / 100} ${c}`}
        />}
      </svg>
      {icon && <span className="absolute inset-0 flex items-center justify-center text-yellow-400" aria-hidden>{icon}</span>}
    </div>
  )
}

export default function DashboardClient({ firstName, workoutsByDay, completedWorkouts, scheduleByDay, scheduleByWeekAndDay, calendarCompletions, completionsByDate, programStartDate, maxWeek = 1, programWeekMeta, streak = 0, lastProgressPhotoDate = null }: DashboardClientProps) {
  const completedSet = new Set(completedWorkouts)
  // False for the server render and the hydration pass (dates and the
  // greeting depend on the phone's clock), true on every client render after
  // that, including arriving here by tapping Home, so in-app navigation draws
  // the content on the first frame instead of flashing a placeholder.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false)
  const [now] = useState(() => new Date())
  const greeting = greetingFor(now.getHours())
  const [menuOpen, setMenuOpen] = useState(false)

  const { data: goalsData } = useSWR('/api/goals', goalsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300000,
    shouldRetryOnError: false,
  })
  const topGoal = (goalsData?.goals || []).find((g) => !g.achieved) || null

  const todayKey = dayKey(now)
  const { data: mealDay } = useSWR(mounted ? `/api/nutrition/meals?day=${todayKey}` : null, mealDayFetcher, {
    revalidateOnFocus: true,
    dedupingInterval: 60000,
    shouldRetryOnError: false,
  })


  const todayDayOfWeek = now.getDay()
  const todayWorkouts = workoutsByDay[todayDayOfWeek] || []
  const tomorrowWorkouts = workoutsByDay[(todayDayOfWeek + 1) % 7] || []

  const isWorkoutCompleted = (workout: Workout) =>
    completedSet.has(`${workout.workoutId}:${workout.clientProgramId}`)
  const hrefFor = (workout: Workout) => `/workout/${workout.workoutId}?clientProgramId=${workout.clientProgramId}`

  const nextWorkout = todayWorkouts.find((w) => !isWorkoutCompleted(w)) || null
  // Everything today except the one the hero card shows (the next one to do,
  // or the first one when they're all done).
  const heroWorkout = nextWorkout ?? todayWorkouts[0] ?? null
  const otherToday = todayWorkouts.filter((w) => w !== heroWorkout)

  // This week, Monday to Sunday, from the same completions the calendar uses.
  const doneDates = new Set(
    Object.keys(calendarCompletions || {})
      .filter((k) => calendarCompletions[k])
      .map((k) => k.split(':')[0]),
  )
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((todayDayOfWeek + 6) % 7))
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
    const key = dayKey(date)
    return {
      key,
      letter: ['S', 'M', 'T', 'W', 'T', 'F', 'S'][date.getDay()],
      date: date.getDate(),
      scheduled: (scheduleByDay[date.getDay()]?.length ?? 0) > 0,
      done: doneDates.has(key),
      today: key === todayKey,
      past: key < todayKey,
    }
  })
  const weekTarget = week.filter((d) => d.scheduled).length
  // Any day trained counts toward the week (a session moved to a rest day
  // still counts), capped so an extra session can't read "4 of 3".
  const weekDone = Math.min(week.filter((d) => d.done).length, weekTarget || Infinity)

  // Calories tile
  const calTarget = mealDay?.target?.calories ?? null
  const calEaten = (mealDay?.logs || []).reduce((n, l) => n + (Number(l.calories) || 0), 0)
  const calLeft = calTarget !== null ? calTarget - calEaten : null

  // Photo tile: same rules as before
  const daysSincePhoto = lastProgressPhotoDate
    ? Math.floor((now.getTime() - new Date(lastProgressPhotoDate).getTime()) / (1000 * 60 * 60 * 24))
    : null
  const photoFirstTime = lastProgressPhotoDate === null
  const photoOverdue = daysSincePhoto !== null && daysSincePhoto >= 28
  const photoRestDayNudge = todayWorkouts.length === 0 && daysSincePhoto !== null && daysSincePhoto >= 7
  const showPhoto = photoOverdue || photoFirstTime || photoRestDayNudge
  const photoCopy = photoFirstTime
    ? { title: 'First photo', subtitle: 'Set your baseline' }
    : photoOverdue
    ? { title: 'Progress photo', subtitle: `${daysSincePhoto} days since the last` }
    : { title: 'Progress photo', subtitle: 'Rest day, good time for one' }

  const goalHasTarget = topGoal?.target_value != null && topGoal.target_value > 0

  if (!mounted) {
    return <div className="px-4 pt-16"><div className="h-56 bg-white/[0.075] rounded-[28px] animate-pulse" /></div>
  }

  const dateLine = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <>
      <SlideOutMenu isOpen={menuOpen} onClose={() => setMenuOpen(false)} />

      {/* The menu button floats over the page with no bar behind it. The
          streak sits at the top of the page and scrolls away with it. */}
      <div className="fixed left-4 z-30 float-top">
        <HamburgerButton onClick={() => setMenuOpen(true)} />
      </div>

      <main className="px-4 pt-2 pb-4">
        <div className="h-10 flex items-center justify-end pr-1">
          {streak > 0 && (
            <span className="flex items-center gap-1 text-yellow-400 font-semibold text-sm">
              <Flame className="w-4 h-4" />
              {streak} {streak === 1 ? 'day' : 'days'}
            </span>
          )}
        </div>

        <header className="px-1 pt-2">
          <p className="text-[15px] text-zinc-400">{dateLine}</p>
          <h1 className="text-[26px] font-bold tracking-tight text-white leading-tight mt-0.5">
            {greeting}, {firstName}
          </h1>
        </header>

        {/* Today's session leads the screen */}
        <section className="mt-5">
          {nextWorkout ? (
            <div className="rounded-[28px] bg-yellow-400 text-black px-[22px] pt-6 pb-[22px]">
              <p className="text-sm font-semibold opacity-70">Today</p>
              <h2 className="text-[27px] font-extrabold tracking-tight leading-[1.15] mt-2 break-words">
                {nextWorkout.workoutName}
              </h2>
              <p className="text-[15px] opacity-75 mt-2.5">
                {nextWorkout.exerciseCount} {nextWorkout.exerciseCount === 1 ? 'exercise' : 'exercises'}, {nextWorkout.programName}
              </p>
              <Link
                href={hrefFor(nextWorkout)}
                className="mt-[22px] h-14 rounded-full bg-black text-yellow-400 flex items-center justify-center gap-2.5 font-semibold text-[17px] active:scale-[0.98] transition-transform"
              >
                <Play className="w-[18px] h-[18px]" strokeWidth={2.4} />
                Start workout
                <LinkPendingLoader />
              </Link>
            </div>
          ) : todayWorkouts.length > 0 ? (
            <Link
              href={hrefFor(todayWorkouts[0])}
              className="flex items-center gap-4 rounded-[28px] bg-white/[0.075] p-5 active:scale-[0.99] transition-transform"
            >
              <span className="w-12 h-12 shrink-0 rounded-full bg-yellow-400 text-black flex items-center justify-center">
                <Check className="w-6 h-6" strokeWidth={2.6} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-semibold text-white">Today&apos;s session is done</p>
                <p className="text-sm text-zinc-400 truncate">{todayWorkouts[0].workoutName}</p>
              </div>
              <span className="text-sm text-zinc-400 flex items-center gap-0.5 shrink-0">
                Review <ChevronRight className="w-4 h-4" />
              </span>
              <LinkPendingLoader />
            </Link>
          ) : (
            <div className="flex items-center gap-4 rounded-[28px] bg-white/[0.075] p-5">
              <span className="w-12 h-12 shrink-0 rounded-full bg-white/10 text-zinc-400 flex items-center justify-center">
                <Moon className="w-6 h-6" />
              </span>
              <div>
                <p className="text-[17px] font-semibold text-white">Rest day</p>
                <p className="text-sm text-zinc-400">Nothing scheduled today. Recover well.</p>
              </div>
            </div>
          )}

          {/* A second session today, if the program has one */}
          {otherToday.length > 0 && (
            <div className="mt-2 space-y-2">
              {otherToday.map((w) => {
                const done = isWorkoutCompleted(w)
                return (
                  <Link
                    key={`${w.workoutId}-${w.clientProgramId}`}
                    href={hrefFor(w)}
                    className="flex items-center gap-3 rounded-2xl bg-white/[0.075] px-4 py-3"
                  >
                    {done ? (
                      <CircleCheck className="w-5 h-5 text-yellow-400 shrink-0" />
                    ) : (
                      <Play className="w-5 h-5 text-yellow-400 shrink-0" />
                    )}
                    <span className={`flex-1 min-w-0 truncate text-[15px] ${done ? 'text-zinc-400' : 'text-white'}`}>
                      {w.workoutName}
                    </span>
                    <span className="text-sm text-zinc-500 shrink-0">{done ? 'Done' : 'Start'}</span>
                  </Link>
                )
              })}
            </div>
          )}
        </section>

        {/* This week, Monday to Sunday */}
        {weekTarget > 0 && (
          <section className="mt-7">
            <div className="flex items-baseline justify-between px-1 mb-3">
              <h2 className="text-[17px] font-semibold text-white">This week</h2>
              <span className="text-sm text-zinc-400 tabular-nums">
                {weekDone} of {weekTarget}
              </span>
            </div>
            <div className="grid grid-cols-7 text-center">
              {week.map((d) => (
                <div key={d.key} className="flex flex-col items-center gap-2">
                  <span className={`text-xs ${d.today ? 'text-white font-semibold' : 'text-zinc-500 font-medium'}`}>
                    {d.letter}
                  </span>
                  {d.done ? (
                    <span className="w-[34px] h-[34px] rounded-full bg-yellow-400 text-black flex items-center justify-center">
                      <Check className="w-4 h-4" strokeWidth={2.8} />
                    </span>
                  ) : d.today ? (
                    <span className="w-[34px] h-[34px] rounded-full ring-2 ring-inset ring-yellow-400 text-yellow-400 flex items-center justify-center text-[13px] font-bold tabular-nums">
                      {d.date}
                    </span>
                  ) : !d.scheduled ? (
                    <span className="w-[34px] h-[34px] flex items-center justify-center text-[13px] text-zinc-500">Rest</span>
                  ) : d.past ? (
                    <span className="w-[34px] h-[34px] rounded-full bg-white/[0.06] flex items-center justify-center text-[13px] text-zinc-600 tabular-nums">
                      {d.date}
                    </span>
                  ) : (
                    <span className="w-[34px] h-[34px] rounded-full bg-white/10" />
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Tiles: calories left, then a goal or a photo nudge */}
        {(() => {
          const tiles: React.ReactNode[] = []
          if (calLeft !== null && calTarget) {
            tiles.push(
              <Tile
                key="cal"
                href="/nutrition"
                title={calLeft >= 0 ? calLeft.toLocaleString() : `${Math.abs(calLeft).toLocaleString()} over`}
                subtitle={calLeft >= 0 ? 'cal left' : 'calories today'}
                leading={<Ring percent={(calEaten / calTarget) * 100} icon={<Utensils className="w-[18px] h-[18px]" />} />}
              />,
            )
          }
          if (showPhoto) {
            tiles.push(
              <Tile
                key="photo"
                href="/progress-pictures"
                title={photoCopy.title}
                subtitle={photoCopy.subtitle}
                leading={<IconBubble><Camera className="w-[22px] h-[22px]" /></IconBubble>}
              />,
            )
          }
          if (goalsData && tiles.length < 2) {
            tiles.push(
              topGoal ? (
                <Tile
                  key="goal"
                  href="/goals"
                  title={topGoal.title}
                  subtitle={goalHasTarget ? `${topGoal.current_value} of ${topGoal.target_value}` : 'Your goal'}
                  leading={
                    goalHasTarget ? (
                      <Ring percent={(topGoal.current_value / (topGoal.target_value as number)) * 100} icon={<Target className="w-[18px] h-[18px]" />} />
                    ) : (
                      <IconBubble><Target className="w-[22px] h-[22px]" /></IconBubble>
                    )
                  }
                />
              ) : (
                <Tile
                  key="goal"
                  href="/goals"
                  title="Set a goal"
                  subtitle="Give sessions a target"
                  leading={<IconBubble><Target className="w-[22px] h-[22px]" /></IconBubble>}
                />
              ),
            )
          }
          if (tiles.length === 0) return null
          return (
            <section className={`mt-7 grid gap-3 ${tiles.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {tiles}
            </section>
          )
        })()}

        {/* Tomorrow */}
        {tomorrowWorkouts.length > 0 && (
          <Link
            href={`/workout/${tomorrowWorkouts[0].workoutId}?clientProgramId=${tomorrowWorkouts[0].clientProgramId}&preview=true`}
            className="flex items-center justify-between gap-3 px-2 pt-5 text-sm"
          >
            <span className="text-zinc-400 min-w-0 truncate">
              Tomorrow: <span className="text-white">{tomorrowWorkouts[0].workoutName}</span>
              {tomorrowWorkouts.length > 1 && <span className="text-zinc-500"> +{tomorrowWorkouts.length - 1}</span>}
            </span>
            <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
          </Link>
        )}

        {/* The month, further down, for looking back and ahead */}
        <section className="mt-9">
          <h2 className="text-[17px] font-semibold text-white px-1 mb-3">This month</h2>
          <WorkoutCalendar
            scheduleByDay={scheduleByDay}
            scheduleByWeekAndDay={scheduleByWeekAndDay}
            completedWorkouts={calendarCompletions}
            completionsByDate={completionsByDate}
            compact={true}
            programStartDate={programStartDate}
            maxWeek={maxWeek}
            programWeekMeta={programWeekMeta}
          />
        </section>
      </main>
    </>
  )
}
