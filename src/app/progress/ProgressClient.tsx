'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import SignedPhoto from '../components/SignedPhoto'
import { useSignedUrls } from '../lib/useSignedUrls'
import Link from 'next/link'
import {
  Flame,
  Weight,
  Camera,
  Dumbbell,
  ChevronRight,
  TrendingUp,
  ChevronDown,
  Trophy,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
} from 'lucide-react'

interface OneRM {
  exercise_name: string
  weight_kg: number
  updated_at: string
}

interface ProgressImage {
  id: string
  image_url: string
  created_at: string
}

interface ProgressPoint {
  date: string
  weight: number
  reps: number
}

interface Estimated1RM {
  exercise_name: string
  weight_kg: number
  reps: number
  estimated_1rm: number
  date: string
}

interface ProgressClientProps {
  oneRMs: OneRM[]
  estimated1RMs: Estimated1RM[]
  progressImages: ProgressImage[]
  weeklyTonnage: number
  tonnageTrendPct: number | null
  monthCompletions: number
  monthScheduled: number
  streak: number
  longestStreak: number
}

type Period = 'week' | 'month' | '3months' | 'year'
type ChartMode = 'volume' | 'exercise'

type VolumePoint = { label: string; value: number }
type ExercisePoint = { date: string; weight: number; reps: number }

// The volume chart's data. Its key is exported so the Progress page can
// start this request alongside its own, instead of after this component
// mounts (they used to load one after the other).
export const volumeChartKey = (period: Period, tz: string) =>
  `/api/progress/tonnage?period=${period}&tz=${encodeURIComponent(tz)}`
export const chartFetcher = (url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(String(r.status))
    return r.json()
  })
const chartOptions = {
  revalidateOnFocus: false,
  dedupingInterval: 300000,
  // Switching period or exercise keeps the current chart up until the new
  // one is in, rather than dropping to a spinner and back.
  keepPreviousData: true,
}

export default function ProgressClient({
  oneRMs,
  estimated1RMs,
  progressImages,
  weeklyTonnage,
  tonnageTrendPct,
  monthCompletions,
  monthScheduled,
  streak,
  longestStreak,
}: ProgressClientProps) {
  // Progress photos are in a private bucket; show them through signed URLs.
  const previewPhotos = progressImages.slice(0, 3)
  const signedPhoto = useSignedUrls('progress-images', previewPhotos.map((img) => img.image_url))

  // Shared period + mode for the unified chart section.
  const [period, setPeriod] = useState<Period>('month')
  const [mode, setMode] = useState<ChartMode>('volume')

  // Exercise mode state
  const [allExercises, setAllExercises] = useState<string[]>([])
  const [selectedExercise, setSelectedExercise] = useState<string>('')
  const [exerciseDropdownOpen, setExerciseDropdownOpen] = useState(false)

  // Chart data, cached per period and exercise, so a chart seen once this
  // session shows at once.
  const [tz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const volume = useSWR<{ series?: VolumePoint[]; tonnage?: number }>(
    mode === 'volume' ? volumeChartKey(period, tz) : null,
    chartFetcher,
    chartOptions,
  )
  const progression = useSWR<{ progression?: { date: string; weight: number; reps: number }[] }>(
    mode === 'exercise' && selectedExercise
      ? `/api/progress/progression?exercise=${encodeURIComponent(selectedExercise)}&period=${period}&tz=${encodeURIComponent(tz)}`
      : null,
    chartFetcher,
    chartOptions,
  )
  const volumePoints: VolumePoint[] = useMemo(() => {
    const d = volume.data
    if (!d) return []
    if (Array.isArray(d.series) && d.series.length > 0) return d.series
    return [{ label: labelFor(period), value: d.tonnage ?? 0 }]
  }, [volume.data, period])
  const exercisePoints: ExercisePoint[] = useMemo(
    () =>
      (progression.data?.progression || []).map((p) => ({
        date: new Date(p.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        weight: p.weight,
        reps: p.reps,
      })),
    [progression.data],
  )
  // Loading only when there's nothing to show yet: before the first answer
  // (an error counts as an answer, and shows the empty state).
  const chartLoading =
    mode === 'volume'
      ? volume.data === undefined && !volume.error
      : !!selectedExercise && progression.data === undefined && !progression.error

  // Merge tested + estimated PRs into one sorted list.
  // Audit fix (2026-08-23): also carry weight_kg through so the display
  // can render "{weight}kg × {reps}" (not "{reps} × {est}" which reads
  // as "5 reps at 117kg").
  const mergedPRs = useMemo(() => {
    const map = new Map<
      string,
      { name: string; tested?: number; estimated: number; weight?: number; reps?: number; date?: string }
    >()
    for (const rm of oneRMs) {
      const key = rm.exercise_name.toLowerCase()
      map.set(key, { name: rm.exercise_name, tested: rm.weight_kg, estimated: 0 })
    }
    for (const est of estimated1RMs) {
      const key = est.exercise_name.toLowerCase()
      const existing = map.get(key)
      if (existing) {
        existing.estimated = est.estimated_1rm
        existing.weight = est.weight_kg
        existing.reps = est.reps
        existing.date = est.date
      } else {
        map.set(key, {
          name: est.exercise_name,
          estimated: est.estimated_1rm,
          weight: est.weight_kg,
          reps: est.reps,
          date: est.date,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aBest = Math.max(a.tested ?? 0, a.estimated)
      const bBest = Math.max(b.tested ?? 0, b.estimated)
      return bBest - aBest
    })
  }, [oneRMs, estimated1RMs])

  // Fetch all exercises once so we can populate the exercise-mode dropdown.
  useEffect(() => {
    let cancelled = false
    fetch('/api/progress/exercises')
      .then((r) => (r.ok ? r.json() : { exercises: [] }))
      .then((d) => {
        if (cancelled) return
        const names = (d.exercises || []).map((e: { name: string }) => e.name)
        setAllExercises(names)
        if (!selectedExercise && names.length > 0) setSelectedExercise(names[0])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])


  return (
    <main className="px-4 pt-5 pb-4 space-y-8">
      {/* 1. Hero stats row */}
      <section className="grid grid-cols-2 gap-3">
        <StatTile
          icon={<Flame className="w-4 h-4" />}
          label="Streak"
          value={`${streak}`}
          sub={`Best ${longestStreak}`}
        />
        <StatTile
          icon={<Weight className="w-4 h-4" />}
          label="This week"
          value={formatTonnage(weeklyTonnage)}
          sub={<TrendBadge pct={tonnageTrendPct} />}
        />
        <StatTile
          icon={<CheckCircle2 className="w-4 h-4" />}
          label="This month"
          value={`${monthCompletions}`}
          sub={monthScheduled > 0 ? `of ${monthScheduled} scheduled` : 'workouts'}
        />
        <StatTile
          icon={<Trophy className="w-4 h-4" />}
          label="PRs tracked"
          value={`${mergedPRs.length}`}
          sub={mergedPRs.length > 0 ? mergedPRs[0].name : 'Add a lift'}
        />
      </section>

      {/* 2. Unified chart card */}
      <section className="rounded-3xl bg-white/[0.075] p-5">
        {/* Mode toggle */}
        <div className="grid grid-cols-2 p-1 bg-white/10 rounded-full">
          <button
            onClick={() => setMode('volume')}
            className={`h-9 rounded-full text-[14px] font-semibold transition-colors ${
              mode === 'volume' ? 'bg-yellow-400 text-black' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Volume
          </button>
          <button
            onClick={() => setMode('exercise')}
            className={`h-9 rounded-full text-[14px] font-semibold transition-colors ${
              mode === 'exercise' ? 'bg-yellow-400 text-black' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Exercise
          </button>
        </div>

        {/* Shared period picker */}
        <div className="flex gap-1.5 mt-3">
          {(['week', 'month', '3months', 'year'] as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`h-8 px-3.5 rounded-full text-[13px] font-medium tabular-nums transition-colors ${
                period === p
                  ? 'bg-yellow-400 text-black'
                  : 'bg-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              {p === '3months' ? '3M' : p === 'year' ? '1Y' : p === 'month' ? '1M' : '1W'}
            </button>
          ))}
        </div>

        {mode === 'exercise' && (
          <div className="relative mt-3">
            <button
              onClick={() => setExerciseDropdownOpen(!exerciseDropdownOpen)}
              className="w-full h-12 flex items-center justify-between px-4 bg-white/10 rounded-2xl text-white text-base"
            >
              <span className="truncate">{selectedExercise || 'Select exercise'}</span>
              <ChevronDown
                className={`w-4 h-4 text-zinc-400 transition-transform flex-shrink-0 ml-2 ${
                  exerciseDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {exerciseDropdownOpen && (
              <div className="absolute top-full left-0 right-0 mt-1.5 bg-zinc-900 rounded-2xl shadow-2xl shadow-black/60 max-h-56 overflow-y-auto z-10 py-1">
                {allExercises.length === 0 ? (
                  <p className="px-4 py-3 text-zinc-500 text-sm">No exercises logged yet</p>
                ) : (
                  allExercises.map((ex) => (
                    <button
                      key={ex}
                      onClick={() => {
                        setSelectedExercise(ex)
                        setExerciseDropdownOpen(false)
                      }}
                      className={`w-full px-4 py-3 text-left text-[15px] hover:bg-white/10 transition-colors ${
                        selectedExercise === ex ? 'text-yellow-400' : 'text-white'
                      }`}
                    >
                      {ex}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        <div className="mt-4">
          {chartLoading ? (
            // Same height as the chart and its total line below, so nothing
            // moves when it lands. The spinner only fades in if it's slow.
            <div className="h-36 flex items-center justify-center">
              <div className="delayed-in">
                <div className="w-5 h-5 border-2 border-yellow-400 border-t-transparent rounded-full animate-spin" />
              </div>
            </div>
          ) : mode === 'volume' ? (
            <VolumeChart points={volumePoints} />
          ) : (
            <ExerciseChart points={exercisePoints} />
          )}
        </div>

        {/* Chart footer stats */}
        {mode === 'exercise' && exercisePoints.length > 0 && (
          <div className="flex items-center justify-between mt-4 pt-4 border-t border-white/10 text-[13px] text-zinc-400 tabular-nums">
            <span>Best: {Math.max(...exercisePoints.map((p) => p.weight))}kg</span>
            <span>{exercisePoints.length} sessions</span>
          </div>
        )}
        {mode === 'volume' && chartLoading && (
          <div aria-hidden className="mt-4 pt-4 border-t border-white/10 text-[13px] invisible">
            <span>Total</span>
          </div>
        )}
        {mode === 'volume' && volumePoints.length > 0 && (
          <div className="flex items-center justify-between mt-4 pt-4 border-t border-white/10 text-[13px] text-zinc-400 tabular-nums">
            <span>
              Total: {formatTonnage(volumePoints.reduce((s, p) => s + (p.value || 0), 0))}
            </span>
          </div>
        )}
      </section>

      {/* 3. This month recap */}
      {(monthCompletions > 0 || monthScheduled > 0) && (
        <section className="rounded-3xl bg-white/[0.075] p-5">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp className="w-[18px] h-[18px] text-yellow-400" />
            <h3 className="text-[17px] font-semibold text-white">This month</h3>
          </div>
          <p className="text-zinc-300 text-[15px] leading-snug">
            You&apos;ve trained{' '}
            <span className="font-bold text-white">{monthCompletions}</span>
            {monthScheduled > 0 ? (
              <>
                {' '}
                of <span className="font-bold text-white">{monthScheduled}</span> scheduled
                {' '}days so far.
              </>
            ) : (
              <> times so far.</>
            )}{' '}
            Longest streak:{' '}
            <span className="font-bold text-yellow-400">{longestStreak}</span>.
          </p>
        </section>
      )}

      {/* 4. Personal records, one list */}
      <section>
        <div className="flex items-baseline justify-between px-1 mb-3">
          <h2 className="text-[17px] font-semibold text-white">Personal records</h2>
          <Link href="/1rm-tracking" className="text-yellow-400 text-sm font-medium inline-flex items-center gap-0.5">
            Track & update
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        {mergedPRs.length === 0 ? (
          <div className="rounded-3xl bg-white/[0.075] p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-3">
              <Dumbbell className="w-[22px] h-[22px] text-yellow-400" />
            </div>
            <p className="text-white text-[15px] font-medium">No PRs recorded yet</p>
            <p className="text-zinc-400 text-sm mt-1">
              Log your workouts to see estimated 1RMs
            </p>
            <Link
              href="/1rm-tracking"
              className="inline-flex items-center gap-0.5 text-yellow-400 text-sm font-medium mt-3"
            >
              Add a lift
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {mergedPRs.slice(0, 6).map((pr) => (
              <PRCard key={pr.name} pr={pr} />
            ))}
          </div>
        )}

        {mergedPRs.length > 6 && (
          <Link
            href="/1rm-tracking"
            className="mt-3 flex items-center justify-center gap-1 text-zinc-400 hover:text-white text-sm font-medium transition-colors"
          >
            See all {mergedPRs.length} lifts
            <ChevronRight className="w-4 h-4" />
          </Link>
        )}
      </section>

      {/* 5. Progress photos */}
      <section>
        <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Progress photos</h2>
        {progressImages.length > 0 ? (
          <Link
            href="/progress-pictures"
            className="block rounded-3xl bg-white/[0.075] overflow-hidden active:scale-[0.99] transition-transform"
          >
            <div className="grid grid-cols-3 gap-0.5">
              {previewPhotos.map((img) => (
                <div key={img.id} className="relative aspect-square bg-white/5">
                  <SignedPhoto src={signedPhoto(img.image_url)} alt="Progress" />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between px-5 py-4">
              <div>
                <p className="text-[15px] font-semibold text-white">
                  {progressImages.length} photo{progressImages.length === 1 ? '' : 's'}
                </p>
                <p className="text-[13px] text-zinc-400 mt-0.5">
                  Tap to see them all & add a new one
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-zinc-500" />
            </div>
          </Link>
        ) : (
          <Link
            href="/progress-pictures"
            className="flex items-center gap-3 p-4 rounded-3xl bg-white/[0.075] active:scale-[0.99] transition-transform"
          >
            <span className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0 text-yellow-400">
              <Camera className="w-[22px] h-[22px]" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[15px] font-semibold text-white">
                Take your first progress photo
              </p>
              <p className="text-[13px] text-zinc-400 mt-0.5">
                The best way to see what a mirror can&apos;t.
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-500" />
          </Link>
        )}
      </section>
    </main>
  )
}

/* ---------- subcomponents ---------- */

function StatTile({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode
  label: string
  value: string
  sub: React.ReactNode
}) {
  return (
    <div className="rounded-3xl bg-white/[0.075] p-4 min-w-0">
      <div className="flex items-center gap-1.5 text-zinc-400 text-[13px] mb-2">
        <span className="text-yellow-400">{icon}</span>
        <span>{label}</span>
      </div>
      <p className="text-[26px] font-bold text-white leading-none tabular-nums">{value}</p>
      <p className="text-[13px] text-zinc-500 mt-2 truncate">{sub}</p>
    </div>
  )
}

function TrendBadge({ pct }: { pct: number | null }) {
  if (pct === null) {
    return <span className="text-zinc-500">No data vs last week</span>
  }
  if (pct === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-zinc-400">
        <Minus className="w-3.5 h-3.5" />
        same
      </span>
    )
  }
  const up = pct > 0
  return (
    <span
      className={`inline-flex items-center gap-0.5 ${
        up ? 'text-yellow-400' : 'text-zinc-400'
      }`}
    >
      {up ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
      {Math.abs(pct)}%
    </span>
  )
}

function PRCard({
  pr,
}: {
  pr: { name: string; tested?: number; estimated: number; weight?: number; reps?: number; date?: string }
}) {
  const primary = pr.tested ?? pr.estimated
  const hasTested = pr.tested !== undefined
  const estBeatsTested = hasTested && pr.estimated > (pr.tested ?? 0)

  return (
    <div className="rounded-3xl bg-white/[0.075] p-4 min-w-0">
      <p className="text-[13px] text-zinc-400 truncate">{pr.name}</p>
      <p className="text-xl font-bold text-white mt-1 tabular-nums">
        {primary}
        <span className="text-zinc-500 text-[13px] font-normal"> kg</span>
      </p>
      <p className="text-[12.5px] mt-1 truncate">
        {hasTested ? (
          <span className="text-yellow-400">Tested</span>
        ) : (
          <span className="text-zinc-500">Estimated</span>
        )}
        {estBeatsTested && (
          <span className="text-zinc-300"> · est {pr.estimated}, time to retest</span>
        )}
        {/* Audit fix (2026-08-23): render "weight × reps" not "reps × est"
            (which read as "5 reps at 117kg"). weight_kg now carried through
            mergedPRs so we can show the actual lift that produced the est. */}
        {!hasTested && pr.reps && pr.weight !== undefined && (
          <span className="text-zinc-500"> · from {pr.weight}kg × {pr.reps}</span>
        )}
      </p>
    </div>
  )
}

function VolumeChart({ points }: { points: VolumePoint[] }) {
  if (points.length === 0) {
    return (
      <div className="h-36 flex items-center justify-center text-zinc-500 text-sm">
        No volume logged in this period
      </div>
    )
  }
  // If we only have a scalar total (one point), render as a big number.
  if (points.length === 1) {
    return (
      <div className="h-36 flex flex-col items-center justify-center">
        <p className="text-[42px] font-extrabold tracking-tight text-white tabular-nums leading-none">
          {formatTonnage(points[0].value)}
        </p>
        <p className="text-sm text-zinc-400 mt-2">{points[0].label}</p>
      </div>
    )
  }
  const max = Math.max(...points.map((p) => p.value), 1)
  // A label under every bar only fits when there are a few of them; with
  // more, the first and last label go under the chart instead.
  const labelEachBar = points.length <= 7
  return (
    <div className="w-full">
      <div className="h-36 flex items-end gap-1">
        {points.map((p, i) => {
          const h = Math.max(4, (p.value / max) * 100)
          return (
            <div key={i} className="flex-1 h-full flex flex-col justify-end items-center gap-1.5">
              <div
                className="w-full bg-yellow-400/80 hover:bg-yellow-400 rounded-t-md transition-colors"
                style={{ height: `${h}%` }}
                title={`${p.label}: ${formatTonnage(p.value)}`}
              />
              {labelEachBar && (
                <span className="text-[12.5px] text-zinc-500 truncate w-full text-center">
                  {p.label}
                </span>
              )}
            </div>
          )
        })}
      </div>
      {!labelEachBar && (
        <div className="flex items-center justify-between text-[12.5px] text-zinc-500 mt-1.5 px-1">
          <span>{points[0].label}</span>
          <span>{points[points.length - 1].label}</span>
        </div>
      )}
    </div>
  )
}

function ExerciseChart({ points }: { points: ExercisePoint[] }) {
  if (points.length === 0) {
    return (
      <div className="h-36 flex items-center justify-center text-zinc-500 text-sm">
        No data yet for this exercise
      </div>
    )
  }
  if (points.length === 1) {
    return (
      <div className="h-36 flex flex-col items-center justify-center">
        <p className="text-[42px] font-extrabold tracking-tight text-white tabular-nums leading-none">
          {points[0].weight}
          <span className="text-zinc-500 text-xl font-normal"> kg</span>
        </p>
        <p className="text-sm text-zinc-400 mt-2">
          {points[0].date} · {points[0].reps} reps
        </p>
        <p className="text-[13px] text-zinc-500 mt-1">
          Log one more session to see a trend line
        </p>
      </div>
    )
  }

  const max = Math.max(...points.map((p) => p.weight))
  const min = Math.min(...points.map((p) => p.weight))
  const range = max - min || 1

  // SVG line chart, viewBox 100×100. We compute point coordinates and
  // build a polyline. Padding on both axes so points aren't clipped.
  const PAD_X = 4
  const PAD_Y = 8
  const W = 100
  const H = 100
  const plotW = W - PAD_X * 2
  const plotH = H - PAD_Y * 2

  const coords = points.map((p, i) => {
    const x = PAD_X + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)
    const y = PAD_Y + (1 - (p.weight - min) / range) * plotH
    return { x, y, point: p }
  })

  const pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join(' ')
  const areaD =
    `M${coords[0].x.toFixed(2)} ${(H - PAD_Y).toFixed(2)} ` +
    coords.map((c) => `L${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join(' ') +
    ` L${coords[coords.length - 1].x.toFixed(2)} ${(H - PAD_Y).toFixed(2)} Z`

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="w-full h-32"
        role="img"
        aria-label="Exercise progression"
      >
        {/* Subtle baseline */}
        <line
          x1={PAD_X}
          x2={W - PAD_X}
          y1={H - PAD_Y}
          y2={H - PAD_Y}
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="0.3"
        />
        {/* Area fill */}
        <path d={areaD} fill="#facc15" fillOpacity="0.12" />
        {/* Line */}
        <path d={pathD} fill="none" stroke="#facc15" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" />
        {/* Points */}
        {coords.map((c, i) => (
          <circle
            key={i}
            cx={c.x}
            cy={c.y}
            r="1.2"
            fill="#facc15"
            stroke="#0a0a0a"
            strokeWidth="0.3"
          >
            <title>{`${c.point.weight}kg × ${c.point.reps} · ${c.point.date}`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex items-center justify-between text-[12.5px] text-zinc-500 mt-1.5 px-1">
        <span>{points[0].date}</span>
        <span>{points[points.length - 1].date}</span>
      </div>
    </div>
  )
}

/* ---------- helpers ---------- */

function labelFor(p: Period) {
  switch (p) {
    case 'week':
      return 'This week'
    case 'month':
      return 'This month'
    case '3months':
      return 'Last 3 months'
    case 'year':
      return 'This year'
  }
}

function formatTonnage(kg: number) {
  if (kg >= 1000) return `${(kg / 1000).toFixed(1)}t`
  return `${Math.round(kg)}kg`
}
