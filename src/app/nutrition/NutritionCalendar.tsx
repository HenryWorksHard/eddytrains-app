'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR, { preload } from 'swr'
import { Check, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react'
import { apiFetch } from '@/app/lib/api'
import { MealDetails, MealToggle, loggedAt, r, total, type Macros, type MealLog } from './meal-parts'

/**
 * Past days of eating, as a month calendar like the workout one on Home.
 *
 * A day is solid green when the calories eaten were at or under the daily
 * target, outlined red when they went over, the same way the workout
 * calendar fills a done day and outlines a missed one. With no plan there is
 * no target, so a day with meals is just marked as logged.
 *
 * Tapping a day opens it: calories and macros eaten against the target, then
 * every meal, and tapping a meal shows what was in it. Read only; today's
 * meals are added and removed in the list above.
 *
 * Each meal keeps the target it was logged against, so a past day is judged
 * by the plan it had, even if the plan has changed since. Today, and days
 * logged before targets were kept, go by the current target.
 */

type History = { from: string; to: string; firstDay: string | null; logs: MealLog[] }
type DayState = 'hit' | 'over' | 'logged' | 'empty' | 'future'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Same shapes as the workout calendar: a filled day met the goal, an
// outlined one didn't.
const CELL: Record<DayState, string> = {
  hit: 'bg-green-500 border-green-500 text-black font-semibold',
  over: 'bg-transparent border-red-400/60 text-red-400',
  logged: 'bg-white/10 border-transparent text-white',
  empty: 'border-transparent text-zinc-500',
  future: 'border-transparent text-zinc-700',
}

function keyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function dateOf(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function addDays(key: string, n: number): string {
  const d = dateOf(key)
  d.setDate(d.getDate() + n)
  return keyOf(d)
}

const monthOf = (key: string) => key.slice(0, 7)

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return keyOf(new Date(y, m, 0))
}

function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  return keyOf(new Date(y, m - 1 + n, 1)).slice(0, 7)
}

const historyKey = (from: string, to: string) => `/api/nutrition/history?from=${from}&to=${to}`

async function historyFetcher(url: string): Promise<History> {
  const res = await apiFetch(url)
  // An expired session redirects to /login, which fetch follows to a 200 page.
  if (res.redirected || !res.ok) throw new Error(String(res.status))
  const data = await res.json()
  if (!data || !Array.isArray(data.logs)) throw new Error('bad history')
  return data as History
}

/**
 * The target a day is judged by: the one kept on its latest meal, else the
 * current target. Today always uses the current one, as the ring above does.
 */
function targetOf(day: string, meals: MealLog[] | undefined, today: string, current: Macros | null): Macros | null {
  if (day !== today && meals) {
    for (let i = meals.length - 1; i >= 0; i--) {
      const t = meals[i].target
      if (t && t.calories > 0) return t
    }
  }
  return current
}

function stateOf(meals: MealLog[] | undefined, target: Macros | null): DayState {
  if (!meals?.length) return 'empty'
  if (!target || target.calories <= 0) return 'logged'
  return r(total(meals).calories) <= r(target.calories) ? 'hit' : 'over'
}

export default function NutritionCalendar({
  target,
  today,
  todayLogs,
}: {
  target: Macros | null
  today: string
  /** Today's meals as the list above has them, so a meal logged or removed there shows here at once. */
  todayLogs: MealLog[]
}) {
  const [month, setMonth] = useState(() => monthOf(today))
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [openMeal, setOpenMeal] = useState<string | null>(null)
  // Learned from the first answer: the first day anything was logged.
  const [firstDay, setFirstDay] = useState<string | null | undefined>(undefined)

  // The API serves a year back, so that's as far as the calendar goes.
  const earliest = addDays(today, -365)
  const rangeFor = (m: string) => {
    const from = `${m}-01` < earliest ? earliest : `${m}-01`
    const end = lastDayOf(m)
    return { from, to: end > today ? today : end }
  }
  const { from, to } = rangeFor(month)
  const { data, error, isLoading } = useSWR(from <= to ? historyKey(from, to) : null, historyFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 30_000,
  })

  useEffect(() => {
    if (data && data.firstDay !== undefined) setFirstDay(data.firstDay)
  }, [data])

  // The first month with anything in it, and never past a year back.
  const firstMonth = useMemo(() => {
    if (!firstDay) return monthOf(today)
    return monthOf(firstDay > earliest ? firstDay : earliest)
  }, [firstDay, earliest, today])
  const canGoBack = month > firstMonth
  const canGoForward = month < monthOf(today)

  // Have the month before ready, so going back is instant.
  useEffect(() => {
    if (!data || !canGoBack) return
    const prev = rangeFor(addMonths(month, -1))
    preload(historyKey(prev.from, prev.to), historyFetcher).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, canGoBack, month])

  const byDay = useMemo(() => {
    const map = new Map<string, MealLog[]>()
    for (const log of data?.logs ?? []) {
      const day = log.logged_on
      if (!day) continue
      const list = map.get(day)
      if (list) list.push(log)
      else map.set(day, [log])
    }
    if (today >= from && today <= to) {
      if (todayLogs.length) map.set(today, todayLogs)
      else map.delete(today)
    }
    return map
  }, [data, todayLogs, today, from, to])

  // Monday first, like the workout calendar.
  const cells = useMemo(() => {
    const first = dateOf(`${month}-01`)
    const lead = (first.getDay() + 6) % 7
    const count = dateOf(lastDayOf(month)).getDate()
    const out: (string | null)[] = Array.from({ length: lead }, () => null)
    for (let d = 1; d <= count; d++) out.push(`${month}-${String(d).padStart(2, '0')}`)
    return out
  }, [month])

  const current = target && target.calories > 0 ? target : null
  const summary = useMemo(() => {
    let logged = 0
    let hit = 0
    let judged = 0
    for (const [day, meals] of byDay) {
      if (monthOf(day) !== month || !meals.length) continue
      logged++
      const state = stateOf(meals, targetOf(day, meals, today, current))
      if (state === 'hit') hit++
      if (state !== 'logged') judged++
    }
    return { logged, hit, judged }
  }, [byDay, month, today, current])

  // Within and over show when any day this month had a target to go by.
  const hasTarget = !!current || summary.judged > 0

  const showDay = (day: string) => {
    setOpenMeal(null)
    setOpenDay(day)
    if (monthOf(day) !== month) setMonth(monthOf(day))
  }
  const closeDay = () => {
    setOpenDay(null)
    setOpenMeal(null)
  }

  useEffect(() => {
    if (!openDay) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDay()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openDay])

  const firstShown = `${firstMonth}-01` < earliest ? earliest : `${firstMonth}-01`
  const monthLabel = dateOf(`${month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  let summaryText = ''
  if (error) summaryText = "This month didn't load. Go to another month and back to try again."
  else if (!data) summaryText = ''
  else if (summary.logged === 0) summaryText = firstDay ? 'No meals logged this month.' : 'Log a meal and the day shows up here.'
  else if (summary.judged > 0) summaryText = `${summary.hit} of ${summary.judged} ${summary.judged === 1 ? 'day' : 'days'} within calories`
  else summaryText = `${summary.logged} ${summary.logged === 1 ? 'day' : 'days'} logged`

  return (
    <section id="past-days" className="scroll-mt-20">
      <h3 className="text-[17px] font-semibold text-white px-1 mb-3">Past days</h3>
      <div className="bg-white/[0.075] rounded-3xl p-4">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0 pl-0.5">
            <h4 className="text-base font-semibold text-white">{monthLabel}</h4>
            <p className="text-[13px] text-zinc-400 mt-0.5 min-h-[1.25rem] tabular-nums">
              {isLoading && !data ? <Loader2 className="w-3.5 h-3.5 mt-0.5 text-zinc-600 animate-spin" /> : summaryText}
            </p>
          </div>
          <div className="flex gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMonth(addMonths(month, -1))}
              disabled={!canGoBack}
              aria-label="Previous month"
              className="p-1.5 bg-white/10 hover:bg-white/15 rounded-full transition-colors disabled:opacity-30"
            >
              <ChevronLeft className="w-3.5 h-3.5 text-zinc-300" />
            </button>
            <button
              type="button"
              onClick={() => setMonth(addMonths(month, 1))}
              disabled={!canGoForward}
              aria-label="Next month"
              className="p-1.5 bg-white/10 hover:bg-white/15 rounded-full transition-colors disabled:opacity-30"
            >
              <ChevronRight className="w-3.5 h-3.5 text-zinc-300" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 mb-1">
          {WEEKDAYS.map((d) => (
            <div key={d} className="text-center text-zinc-500 font-medium py-1 text-[10px]">{d}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((day, i) => {
            if (!day) return <div key={`lead-${i}`} className="aspect-square" />
            const meals = byDay.get(day)
            const state: DayState = day > today ? 'future' : stateOf(meals, targetOf(day, meals, today, current))
            const isToday = day === today
            const tappable = state !== 'future' && state !== 'empty'
            const content = (
              <div
                className={`aspect-square rounded-lg border flex flex-col items-center justify-center transition-transform ${CELL[state]} ${
                  tappable ? 'active:scale-95' : ''
                } ${isToday ? 'ring-2 ring-yellow-400' : ''}`}
              >
                <span className={`text-xs ${isToday && state === 'empty' ? 'text-yellow-400 font-bold' : isToday ? 'font-bold' : ''}`}>
                  {Number(day.slice(8))}
                </span>
                {meals && meals.length > 0 && (
                  <span className="flex gap-0.5 mt-0.5" aria-hidden>
                    {meals.slice(0, 4).map((m) => (
                      <span key={m.id} className="w-1 h-1 rounded-full bg-current opacity-50" />
                    ))}
                  </span>
                )}
              </div>
            )
            if (!tappable) return <div key={day}>{content}</div>
            const eaten = r(total(meals ?? []).calories)
            const verdict = state === 'hit' ? ', within calories' : state === 'over' ? ', over calories' : ''
            return (
              <button
                key={day}
                type="button"
                onClick={() => showDay(day)}
                aria-label={`${dateOf(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, ${eaten.toLocaleString()} calories${verdict}`}
                className="focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-lg"
              >
                {content}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 mt-4 pt-3 border-t border-white/10 text-xs">
          {hasTarget ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-green-500" />
                <span className="text-zinc-400">Within calories</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border border-red-400/70" />
                <span className="text-zinc-400">Over calories</span>
              </span>
            </>
          ) : (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
              <span className="text-zinc-400">Meals logged</span>
            </span>
          )}
        </div>
      </div>

      {openDay && (
        <DaySheet
          day={openDay}
          today={today}
          meals={byDay.get(openDay) ?? []}
          loading={monthOf(openDay) === month && !data && !error}
          failed={!!error}
          target={targetOf(openDay, byDay.get(openDay), today, current)}
          canPrev={openDay > firstShown}
          canNext={openDay < today}
          onStep={(n) => showDay(addDays(openDay, n))}
          onClose={closeDay}
          openMeal={openMeal}
          onToggleMeal={(key) => setOpenMeal((k) => (k === key ? null : key))}
        />
      )}
    </section>
  )
}

function DaySheet({
  day,
  today,
  meals,
  loading,
  failed,
  target,
  canPrev,
  canNext,
  onStep,
  onClose,
  openMeal,
  onToggleMeal,
}: {
  day: string
  today: string
  meals: MealLog[]
  loading: boolean
  failed: boolean
  target: Macros | null
  canPrev: boolean
  canNext: boolean
  onStep: (n: number) => void
  onClose: () => void
  openMeal: string | null
  onToggleMeal: (key: string) => void
}) {
  const date = dateOf(day)
  const title = day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : date.toLocaleDateString(undefined, { weekday: 'long' })
  const eaten = total(meals)
  const diff = target ? r(target.calories) - r(eaten.calories) : 0

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-md flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${title}, ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`}
        className="w-full sm:max-w-lg max-h-[88svh] overflow-y-auto bg-[rgba(24,24,24,0.85)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-[34px] sm:rounded-[34px] p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 mb-5">
          <div className="flex-1 min-w-0">
            <h2 className="text-[19px] font-semibold text-white">{title}</h2>
            <p className="text-[13px] text-zinc-400 mt-0.5">
              {date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onStep(-1)}
            disabled={!canPrev}
            aria-label="Previous day"
            className="w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-30"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onStep(1)}
            disabled={!canNext}
            aria-label="Next day"
            className="w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-30"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-zinc-500 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="h-40 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-zinc-600 animate-spin" />
          </div>
        ) : meals.length === 0 ? (
          <p className="rounded-2xl bg-white/[0.075] p-4 text-zinc-400 text-sm">
            {failed ? "This day didn't load. Check your connection and try again." : 'Nothing logged on this day.'}
          </p>
        ) : (
          <>
            <div className="rounded-3xl bg-white/[0.075] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[34px] font-extrabold tracking-tight text-white tabular-nums leading-none">
                    {r(eaten.calories).toLocaleString()}
                  </div>
                  <p className="text-sm text-zinc-400 mt-2 tabular-nums">
                    {target ? `of ${r(target.calories).toLocaleString()} calories` : 'calories eaten'}
                  </p>
                </div>
                {target && (
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-medium tabular-nums ${
                      diff >= 0 ? 'bg-green-500/15 text-green-400' : 'bg-red-400/15 text-red-400'
                    }`}
                  >
                    {diff >= 0 && <Check className="w-3.5 h-3.5" strokeWidth={2.6} />}
                    {diff > 0 ? `${diff.toLocaleString()} under` : diff === 0 ? 'On target' : `${Math.abs(diff).toLocaleString()} over`}
                  </span>
                )}
              </div>
              {target ? (
                <div className="grid grid-cols-3 gap-3.5 mt-6">
                  <MacroEaten label="protein" eaten={eaten.protein} target={target.protein} />
                  <MacroEaten label="carbs" eaten={eaten.carbs} target={target.carbs} />
                  <MacroEaten label="fat" eaten={eaten.fats} target={target.fats} />
                </div>
              ) : (
                <p className="text-zinc-500 text-[13px] mt-3 tabular-nums">
                  Protein {r(eaten.protein)} g, carbs {r(eaten.carbs)} g, fat {r(eaten.fats)} g
                </p>
              )}
            </div>

            <div className="flex items-baseline justify-between px-1 mt-6 mb-3">
              <h3 className="text-[17px] font-semibold text-white">
                {meals.length} {meals.length === 1 ? 'meal' : 'meals'}
              </h3>
              <span className="text-zinc-500 text-[13px]">Tap one to see what was in it</span>
            </div>
            <ul className="space-y-2">
              {meals.map((meal) => {
                const key = `day:${meal.id}`
                return (
                  <li key={meal.id} className="rounded-2xl bg-white/[0.075] px-4">
                    <div className="flex">
                      <MealToggle meal={meal} panelId={key} open={openMeal === key} onToggle={() => onToggleMeal(key)} className="py-3.5" />
                    </div>
                    <MealDetails meal={meal} panelId={key} open={openMeal === key} footnote={loggedAt(meal.created_at)} />
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}

/** One macro for a past day: how much was eaten, against the target. */
function MacroEaten({ label, eaten, target }: { label: string; eaten: number; target: number }) {
  const over = target > 0 && r(eaten) > r(target)
  const pct = target > 0 ? Math.min(100, (eaten / target) * 100) : 0
  return (
    <div>
      <div className="h-[5px] bg-white/10 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${over ? 'bg-red-400' : 'bg-yellow-400'}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="text-[17px] font-bold text-white tabular-nums mt-2.5">{r(eaten)} g</div>
      <p className="text-[13px] text-zinc-400 tabular-nums">
        {label}
        {target > 0 && ` of ${r(target)}`}
      </p>
    </div>
  )
}
