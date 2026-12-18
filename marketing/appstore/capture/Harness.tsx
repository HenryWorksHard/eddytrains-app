'use client'
// App Store capture screens. NOT part of the app: to use them, copy this
// folder's Harness.tsx, page.tsx and route.ts (route.ts into a screen/
// subfolder) to src/app/privacy/design-preview/, which is git-excluded so it
// never deploys. See marketing/appstore/README.md, "Recapturing the screens".
//
// Renders the real client screens with demo data, without signing in. Demo
// persona: Alex, on "Strength Block A".
//
// The clock is pinned to Thu 10 Dec 2026, 9:41 am, and every /api call is
// answered from the fixtures below. The screen is picked by ?s=, or by the
// text in marketing/appstore/capture/.screen (polled), so captures can
// switch screens from the shell.
import DashboardClient from '@/app/dashboard/ClientDashboardContent'
import MealTracker from '@/app/nutrition/MealTracker'
import BottomNav from '@/app/components/BottomNav'
import PageHeader from '@/app/components/PageHeader'
import ProgressClient from '@/app/progress/ProgressClient'
import GoalsPage from '@/app/goals/page'
import CmpdLoader from '@/components/CmpdLoader'
import { useEffect, useState } from 'react'
import { Calculator } from 'lucide-react'
import ExerciseCard from '@/app/workout/[id]/ExerciseCard'
import WorkoutHeader from '@/app/workout/[id]/WorkoutHeader'
import { WorkoutProgressProvider, useWorkoutProgressSetter } from '@/app/workout/[id]/WorkoutProgress'

// ---- pinned clock -----------------------------------------------------------
if (typeof window !== 'undefined' && !(window as unknown as { __clock?: boolean }).__clock) {
  ;(window as unknown as { __clock?: boolean }).__clock = true
  const RealDate = Date
  const offset = new RealDate(2026, 11, 10, 9, 41, 0).getTime() - RealDate.now()
  class PinnedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset)
      // @ts-expect-error spread into Date's overloads
      else super(...args)
    }
    static now() {
      return RealDate.now() + offset
    }
  }
  ;(window as unknown as { Date: DateConstructor }).Date = PinnedDate as unknown as DateConstructor
}

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dayIso = (d: number) => `2026-12-${String(d).padStart(2, '0')}`

// ---- workout ----------------------------------------------------------------
const mkSets = (n: number, reps: string, rir: string) =>
  Array.from({ length: n }, (_, i) => ({ set_number: i + 1, reps, intensity_type: 'rir', intensity_value: rir, rest_bracket: '120-180', weight_type: 'freeweight' }))
const logs = (w: number, reps: number[]) => reps.map((r, i) => ({ set_number: i + 1, weight_kg: w, reps_completed: r }))
const EX = [
  { id: 'e1', name: 'Barbell Bench Press', sets: mkSets(4, '6-8', '2'), logs: logs(92.5, [8, 8, 7, 7]), prev: logs(90, [8, 8, 7, 6]), sum: '2 RIR' },
  { id: 'e2', name: 'Barbell Row', sets: mkSets(4, '8-10', '2'), logs: logs(80, [10]), prev: logs(77.5, [10, 10, 9, 9]), sum: '2 RIR' },
  { id: 'e3', name: 'Incline Dumbbell Press', sets: mkSets(3, '8-12', '1'), logs: [], prev: logs(32.5, [11, 10, 9]), sum: '1 RIR' },
  { id: 'e4', name: 'Seated Cable Row', sets: mkSets(3, '10-12', '1'), logs: [], prev: logs(65, [12, 11, 10]), sum: '1 RIR' },
  { id: 'e5', name: 'Lateral Raise', sets: mkSets(3, '12-15', '1'), logs: [], prev: logs(10, [15, 14, 13]), sum: '1 RIR' },
  { id: 'e6', name: 'EZ-Bar Curl', sets: mkSets(3, '10-12', '1'), logs: [], prev: logs(35, [12, 11, 10]), sum: '1 RIR' },
]
function SetProgress() {
  const set = useWorkoutProgressSetter()
  useEffect(() => {
    set?.({ complete: [true, false, false, false, false, false], currentIndex: 1, ids: EX.map((e) => e.id) })
  }, [set])
  return null
}
function WorkoutScreen() {
  return (
    <WorkoutProgressProvider>
      <SetProgress />
      <div className="min-h-screen pb-nav">
        <WorkoutHeader totalExercises={EX.length} title="Upper B" subtitle="Thursday, Strength Block A" />
        <main className="px-4 py-4 space-y-3">
          {EX.map((e, i) => (
            <ExerciseCard
              key={e.id}
              exerciseId={e.id}
              exerciseName={e.name}
              index={i}
              sets={e.sets}
              intensitySummary={e.sum}
              previousLogs={e.prev}
              existingLogs={e.logs}
              onLogUpdate={() => {}}
              onSetSkipToggle={() => {}}
              isCurrent={i === 1}
              nextExercise={EX[i + 1] ? { id: EX[i + 1].id, name: EX[i + 1].name } : null}
            />
          ))}
        </main>
        <BottomNav />
      </div>
    </WorkoutProgressProvider>
  )
}

// ---- api fixtures -------------------------------------------------------------
const item = (name: string, portion: string, calories: number, protein: number, carbs: number, fats: number) => ({ name, portion, calories, protein, carbs, fats })
const meals = {
  day: '2026-12-10',
  target: { calories: 2600, protein: 180, carbs: 290, fats: 75 },
  logs: [
    { id: '1', name: 'Oats with whey and banana', calories: 612, protein: 42, carbs: 86, fats: 11, items: [], source: 'ai', saved_meal_id: null, logged_on: '2026-12-10', created_at: '' },
    { id: '2', name: 'Chicken, rice and broccoli', calories: 655, protein: 54, carbs: 82, fats: 12, items: [], source: 'ai', saved_meal_id: 's1', logged_on: '2026-12-10', created_at: '' },
  ],
  saved: [
    { id: 's1', name: 'Chicken, rice and broccoli', calories: 655, protein: 54, carbs: 82, fats: 12, items: [], times_logged: 6, last_logged_at: null, created_at: '' },
    { id: 's2', name: 'Greek yoghurt, berries and granola', calories: 384, protein: 28, carbs: 46, fats: 9, items: [], times_logged: 4, last_logged_at: null, created_at: '' },
    { id: 's3', name: 'Steak, potatoes and greens', calories: 742, protein: 58, carbs: 54, fats: 30, items: [], times_logged: 3, last_logged_at: null, created_at: '' },
  ],
  consented: true,
  photosLeft: 25,
}
const estimate = {
  name: 'Salmon poke bowl',
  items: [
    item('Salmon, raw', '120 g', 250, 24, 0, 16),
    item('Sushi rice', '1 cup, 190 g', 242, 4, 53, 1),
    item('Edamame and avocado', '1/2 cup and 1/4 avocado', 174, 10, 11, 11),
  ],
  confidence: 'high',
  assumptions: 'Assumed a standard takeaway bowl. Change the rice if yours was a half serve.',
  photosLeft: 22,
}
const goals = [
  { id: 'g1', title: 'Bench press 100 kg', kind: 'lift', metric: 'Barbell Bench Press', target_value: 100, current_value: 92.5, target_date: '2027-03-01', achieved: false, achieved_at: null, created_at: '2026-10-01' },
  { id: 'g2', title: 'Squat 160 kg', kind: 'lift', metric: 'Barbell Back Squat', target_value: 160, current_value: 142.5, target_date: '2027-04-01', achieved: false, achieved_at: null, created_at: '2026-10-01' },
  { id: 'g3', title: '40 sessions this block', kind: 'workouts', metric: null, target_value: 40, current_value: 31, target_date: '2027-01-31', achieved: false, achieved_at: null, created_at: '2026-10-05' },
]
const exercises = ['Barbell Bench Press', 'Barbell Back Squat', 'Conventional Deadlift', 'Barbell Row', 'Overhead Press']
// Bench: 10 weeks of steady progress
const benchProgression = [
  ['2026-10-01', 82.5, 8], ['2026-10-08', 85, 7], ['2026-10-15', 85, 8], ['2026-10-22', 87.5, 7], ['2026-10-29', 87.5, 8],
  ['2026-11-05', 90, 7], ['2026-11-12', 90, 8], ['2026-11-19', 90, 8], ['2026-11-26', 92.5, 7], ['2026-12-03', 92.5, 8],
].map(([date, weight, reps]) => ({ date: `${date}T07:00:00Z`, weight, reps }))
const tonnage = {
  tonnage: 18450,
  series: [
    { label: '9 Nov', value: 15200 }, { label: '16 Nov', value: 16100 }, { label: '23 Nov', value: 16900 },
    { label: '30 Nov', value: 17650 }, { label: '7 Dec', value: 18450 },
  ],
}

if (typeof window !== 'undefined' && !(window as unknown as { __mocked?: boolean }).__mocked) {
  ;(window as unknown as { __mocked?: boolean }).__mocked = true
  const real = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.includes('/api/nutrition/meals/analyze')) {
      await new Promise((r) => setTimeout(r, 1200))
      return json(estimate)
    }
    if (url.includes('/api/nutrition/meals')) return json(meals)
    if (url.includes('/api/goals')) return json({ goals })
    if (url.includes('/api/progress/exercises')) return json({ exercises: exercises.map((name) => ({ name })) })
    if (url.includes('/api/progress/tonnage')) return json(tonnage)
    if (url.includes('/api/progress/progression')) return json({ progression: benchProgression })
    if (url.includes('/api/')) return json({})
    return real(input, init)
  }
}

// ---- home ---------------------------------------------------------------------
const sched = (d: number, name: string) => [
  { dayOfWeek: d, workoutId: `w${d}`, workoutName: name, programName: 'Strength Block A', programCategory: 'strength', clientProgramId: 'cp' },
]
const scheduleByDay: Record<number, ReturnType<typeof sched>> = { 1: sched(1, 'Upper A'), 2: sched(2, 'Lower A'), 4: sched(4, 'Upper B'), 5: sched(5, 'Lower B') }
const workoutsByDay = Object.fromEntries(Object.entries(scheduleByDay).map(([d, s]) => [d, s.map((w) => ({ ...w, exerciseCount: 6 }))]))
const done: Record<string, boolean> = {}
for (const d of [1, 3, 4, 7, 8]) done[dayIso(d)] = true
for (const [m, d] of [[10, 2], [10, 3], [10, 5], [10, 6], [10, 9], [10, 10], [10, 12], [10, 13], [10, 16], [10, 17], [10, 19], [10, 20], [10, 23], [10, 24], [10, 26], [10, 27], [10, 30]]) {
  done[`2026-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`] = true
}

// ---- screens --------------------------------------------------------------------
function Screen({ screen }: { screen: string }) {
  if (screen === 'workout') return <WorkoutScreen />
  if (screen === 'loader') return <CmpdLoader />
  if (screen === 'nutrition' || screen === 'meal') {
    return (
      <div className="min-h-screen pb-nav">
        <header className="px-5 pt-4 flex items-center justify-between">
          <h1 className="text-[26px] font-bold tracking-tight text-white">Nutrition</h1>
          <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-zinc-300">
            <Calculator className="w-[18px] h-[18px]" />
          </span>
        </header>
        <main className="px-4 pt-5 pb-4 space-y-8">
          <MealTracker target={meals.target} />
        </main>
        <BottomNav />
      </div>
    )
  }
  if (screen === 'progress') {
    return (
      <div className="min-h-screen pb-nav">
        <PageHeader title="Progress" />
        <ProgressClient
          oneRMs={[
            { exercise_name: 'Conventional Deadlift', weight_kg: 190, updated_at: '2026-11-20' },
            { exercise_name: 'Barbell Back Squat', weight_kg: 150, updated_at: '2026-11-27' },
            { exercise_name: 'Barbell Bench Press', weight_kg: 105, updated_at: '2026-12-03' },
          ]}
          estimated1RMs={[
            { exercise_name: 'Barbell Bench Press', weight_kg: 92.5, reps: 8, estimated_1rm: 117.2, date: '2026-12-03' },
            { exercise_name: 'Barbell Back Squat', weight_kg: 130, reps: 6, estimated_1rm: 156, date: '2026-12-07' },
            { exercise_name: 'Conventional Deadlift', weight_kg: 160, reps: 5, estimated_1rm: 186.7, date: '2026-12-08' },
          ]}
          progressImages={[]}
          weeklyTonnage={18450}
          tonnageTrendPct={4.5}
          monthCompletions={6}
          monthScheduled={7}
          streak={9}
          longestStreak={14}
        />
        <BottomNav />
      </div>
    )
  }
  if (screen === 'goals') return <GoalsPage />
  return (
    <div className="min-h-screen pb-nav">
      <DashboardClient
        firstName="Alex"
        workoutsByDay={workoutsByDay}
        programCount={1}
        completedWorkouts={[]}
        scheduleByDay={scheduleByDay}
        calendarCompletions={done}
        streak={9}
        lastProgressPhotoDate="2026-12-01"
      />
      <BottomNav />
    </div>
  )
}

function LoaderTest() {
  const [phase, setPhase] = useState(-1)
  useEffect(() => {
    if (!location.search.includes('auto')) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const run = () => {
      setPhase(0)
      timers.push(setTimeout(() => setPhase(1), 1200))
      timers.push(setTimeout(() => setPhase(2), 2400))
      timers.push(setTimeout(() => setPhase(0), 4400))
      timers.push(setTimeout(() => setPhase(2), 4500))
      timers.push(setTimeout(run, 6000))
    }
    timers.push(setTimeout(run, 1000))
    return () => timers.forEach(clearTimeout)
  }, [])
  return <div className="p-6 text-white text-2xl">{phase === 0 && <CmpdLoader key="a" />}{phase === 1 && <CmpdLoader key="b" />}{phase === 2 && 'Loaded'}</div>
}

export default function Harness({ screen: initial }: { screen: string }) {
  const [mounted, setMounted] = useState(false)
  const [screen, setScreen] = useState(initial)

  useEffect(() => setMounted(true), [])

  // Follow the screen file, so captures can switch screens from the shell.
  useEffect(() => {
    let last = ''
    const t = setInterval(async () => {
      try {
        const s = (await (await fetch('/privacy/design-preview/screen', { cache: 'no-store' })).text()).trim()
        if (s && s !== last) {
          last = s
          const name = s.split(':')[0]
          setScreen(name)
          // Give the tab bar the real address, so the right tab is lit.
          const path = { home: '/dashboard', workout: '/workout/demo', meal: '/nutrition', nutrition: '/nutrition', progress: '/progress', goals: '/goals' }[name]
          if (path) window.history.replaceState(null, '', path)
          window.scrollTo(0, Number(s.split(':')[1] || 0))
        }
      } catch {}
    }, 400)
    return () => clearInterval(t)
  }, [])

  if (!mounted) return null
  return (
    <>
      <style>{'nextjs-portal{display:none!important}'}</style>
      {screen === 'loadertest' ? <LoaderTest /> : <Screen key={screen} screen={screen} />}
    </>
  )
}
