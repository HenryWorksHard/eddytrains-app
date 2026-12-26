'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Camera, Check, History, ImagePlus, Loader2, Plus, Trash2, X } from 'lucide-react'
import { useSWRConfig } from 'swr'
import { apiDelete, apiFetch, apiPatch, apiPost } from '@/app/lib/api'
import { compressImage } from '@/app/lib/imageUtils'
import {
  CATEGORY_LABEL,
  MAX_ITEMS,
  MEAL_CATEGORIES,
  categoryFor,
  cleanCategory,
  cleanItems,
  cleanMealName,
  clip,
  sumItems,
  type MealCategory,
} from '@/app/lib/meal-items'
import { hapticNotify, photoProblem, pickImage, preparePhotoPicker } from '@/lib/native'
import { MealDetails, MealToggle, loggedAt, macroLine, r, total, type Item, type Macros, type MealLog } from './meal-parts'
import NutritionCalendar from './NutritionCalendar'

export type { Macros } from './meal-parts'

/**
 * Today's meal log, under the client's nutrition plan.
 *
 * Photo a meal (up to four photos, with an optional note for what they can't
 * show), or just describe it in words with no photo. Claude estimates it, the
 * client corrects anything that looks off and logs it.
 * Logged meals are subtracted from the plan to show what's left for the day,
 * and each one can be saved to "My meals" so next time it's a single tap
 * with no photo and no AI call. Tapping a meal in either list opens what's in
 * it: the totals spelled out, then each food with its portion and numbers.
 *
 * My meals is sorted into Breakfast, Lunch, Dinner and Snacks, as tabs that
 * open on the one for the time of day. A new meal's category comes from the
 * estimate (the food and the time it's logged) and shows on the review step;
 * any saved meal can be moved from its details.
 *
 * Past days are in the calendar under My meals (NutritionCalendar).
 *
 * Only names and numbers are kept. The photos and the note or description go
 * to the analyze route for that one request and are dropped.
 */

type SavedMeal = Macros & { id: string; name: string; items: Item[]; times_logged: number; category?: string | null }
type Draft = {
  name: string
  items: Item[]
  confidence: 'high' | 'medium' | 'low'
  assumptions: string
  save: boolean
  category: MealCategory
}
type Tab = 'all' | MealCategory
const TABS: Tab[] = ['all', ...MEAL_CATEGORIES]
/** A meal saved before categories existed, or in the minutes before the migration ran, shows under Snacks. */
const categoryOf = (meal: SavedMeal): MealCategory => cleanCategory(meal.category) ?? 'snack'

/** The device's clock as HH:MM, for the estimate's category. */
function clockTime(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
type Step = 'closed' | 'consent' | 'photo' | 'analyzing' | 'review'

const ERRORS: Record<string, string> = {
  limit: "You've used today's 25 estimates. Tick off a saved meal instead, or try again tomorrow.",
  refused: "That one couldn't be estimated. Try another photo, or describe it instead.",
  failed: "Couldn't work that one out. Try again, or add a little more detail.",
  need_description: 'Add a photo, or describe what you ate.',
  busy: 'The estimator is busy right now. Try again in a minute.',
  bad_image: "Those photos couldn't be read. Try again with fewer or different photos.",
  save_failed: "Couldn't save that. Check your connection and try again.",
}

function localDay(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

const MAX_PHOTOS = 4
// Vercel caps a request body at 4.5 MB; keep all photos' base64 under this.
const MAX_TOTAL_BASE64 = 4_000_000

type Photo = { blob: Blob; url: string }

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * The JSON object an API route answered with, or null. When the session has
 * expired the middleware redirects to /login and fetch follows it to a 200
 * HTML page, so a redirect or a body that isn't a JSON object is a failure.
 */
async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  if (res.redirected) return null
  const data: unknown = await res.json().catch(() => null)
  return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
}

/** Items as they'll be logged: a blank name becomes "Item" instead of the item being dropped. */
function itemsToLog(items: Item[]): Item[] {
  return items.map((i) => (i.name.trim() ? i : { ...i, name: 'Item' }))
}

/** Puts a row back where it was after a failed delete, unless it's already there. */
function putBack<T extends { id: string }>(list: T[], row: T, index: number): T[] {
  if (list.some((x) => x.id === row.id)) return list
  const at = index < 0 ? list.length : index
  return [...list.slice(0, at), row, ...list.slice(at)]
}

type MealDayCache = { logs: MealLog[]; saved: SavedMeal[]; consented?: boolean; photosLeft?: number | null; target?: unknown }

const mealDayKey = (day: string) => `/api/nutrition/meals?day=${day}`

export default function MealTracker({ target }: { target: Macros | null }) {
  // Home loads the same day of meals into the shared SWR cache (same key), so
  // coming here from Home starts with the ring already drawn; the fresh copy
  // loads underneath. Only read on the client, after navigation, so it can't
  // differ from the server render.
  const { cache, mutate } = useSWRConfig()
  const [cached] = useState<MealDayCache | null>(() => {
    if (typeof window === 'undefined') return null
    const c = cache.get(mealDayKey(localDay()))?.data as MealDayCache | null | undefined
    return c && Array.isArray(c.logs) && Array.isArray(c.saved) ? c : null
  })
  const [day, setDay] = useState(localDay)
  const dayRef = useRef(day)
  dayRef.current = day
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(cached ? 'ready' : 'loading')
  const [logs, setLogs] = useState<MealLog[]>(cached?.logs ?? [])
  const [saved, setSaved] = useState<SavedMeal[]>(cached?.saved ?? [])
  const [consented, setConsented] = useState(!!cached?.consented)
  const [photosLeft, setPhotosLeft] = useState<number | null>(typeof cached?.photosLeft === 'number' ? cached.photosLeft : null)

  const [step, setStep] = useState<Step>('closed')
  const [photos, setPhotos] = useState<Photo[]>([])
  const urls = useRef(new Set<string>())
  const [note, setNote] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [sheetError, setSheetError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Saved meals being logged right now. The ref is the guard, so a second tap
  // before the re-render can't log the same meal twice; the state drives the
  // spinners.
  const inFlight = useRef(new Set<string>())
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set())
  const [justLogged, setJustLogged] = useState<string | null>(null)
  // The one meal opened to show what's in it, as "log:<id>" or "saved:<id>".
  const [openMeal, setOpenMeal] = useState<string | null>(null)
  const toggleMeal = (key: string) => setOpenMeal((k) => (k === key ? null : key))
  // My meals opens on the tab for the time of day, and follows the clock when
  // the app comes back later, until a tab is picked by hand.
  const [tab, setTab] = useState<Tab>(() => categoryFor())
  const [tabPicked, setTabPicked] = useState(false)
  useEffect(() => {
    if (tabPicked) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTab(categoryFor())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [tabPicked])
  const pickTab = (next: Tab) => {
    setTabPicked(true)
    setTab(next)
    setOpenMeal(null)
  }

  const load = useCallback(async (forDay: string) => {
    try {
      const res = await apiFetch(`/api/nutrition/meals?day=${forDay}`)
      const data = await readJson(res)
      if (!res.ok || !data || !Array.isArray(data.logs) || !Array.isArray(data.saved)) {
        throw new Error(String(res.status))
      }
      setLogs(data.logs)
      setSaved(data.saved)
      setConsented(!!data.consented)
      setPhotosLeft(typeof data.photosLeft === 'number' ? data.photosLeft : null)
      setStatus('ready')
    } catch (e) {
      console.error('[MealTracker] load failed', e)
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    load(day)
  }, [day, load])

  // Keep Home's copy in step, so going back after logging or removing a meal
  // shows the new calories straight away instead of a cached minute-old count.
  useEffect(() => {
    if (status !== 'ready') return
    mutate(
      mealDayKey(day),
      (prev: MealDayCache | null | undefined) => ({ ...(prev ?? {}), day, logs, saved, consented, photosLeft, target: prev?.target ?? target }),
      { revalidate: false },
    )
  }, [status, day, logs, saved, consented, photosLeft, target, mutate])

  // The app can sit open overnight. Roll over to the new day when it comes
  // back to the foreground.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const today = localDay()
      if (dayRef.current === today) return
      // Loading first, so yesterday's meals are never written back to Home's
      // cache under today's date while today's are fetched.
      setStatus('loading')
      setDay(today)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => { void preparePhotoPicker() }, [])

  // Object URLs for the previews are freed when a photo is removed, when the
  // sheet closes, and on unmount.
  useEffect(() => {
    const live = urls.current
    return () => live.forEach((u) => URL.revokeObjectURL(u))
  }, [])
  const dropUrl = (url: string) => {
    URL.revokeObjectURL(url)
    urls.current.delete(url)
  }

  const eaten = useMemo(() => total(logs), [logs])
  // Worked out exactly as the server will, so the Total shown is what gets logged.
  const draftTotals = useMemo(() => sumItems(cleanItems(itemsToLog(draft?.items ?? []))), [draft])

  const closeSheet = () => {
    setStep('closed')
    photos.forEach((p) => dropUrl(p.url))
    setPhotos([])
    setNote('')
    setDraft(null)
    setSheetError(null)
  }

  const openAdd = () => {
    setSheetError(null)
    setStep(consented ? 'photo' : 'consent')
  }

  const allow = async () => {
    setSaving(true)
    try {
      const res = await apiPost('/api/nutrition/ai-consent')
      if (!res.ok || !(await readJson(res))) throw new Error(String(res.status))
      setConsented(true)
      setStep('photo')
    } catch {
      setSheetError(ERRORS.save_failed)
    } finally {
      setSaving(false)
    }
  }

  const turnOff = async () => {
    try {
      const res = await apiDelete('/api/nutrition/ai-consent')
      if (!res.ok || !(await readJson(res))) throw new Error(String(res.status))
      setConsented(false)
    } catch {
      hapticNotify('error')
      alert(ERRORS.save_failed)
    }
  }

  const addPhoto = async () => {
    if (photos.length >= MAX_PHOTOS) return
    setSheetError(null)
    let blob: Blob | null
    try {
      blob = await pickImage('ask')
    } catch (e) {
      hapticNotify('error')
      setSheetError(photoProblem(e))
      return
    }
    if (!blob) return
    const url = URL.createObjectURL(blob)
    urls.current.add(url)
    setPhotos((list) => (list.length >= MAX_PHOTOS ? list : [...list, { blob, url }]))
  }

  const removePhoto = (url: string) => {
    dropUrl(url)
    setPhotos((list) => list.filter((p) => p.url !== url))
  }

  // ~1000px JPEGs, shrunk further if all of them together would be too big
  // for one request.
  const encodePhotos = async (list: Photo[]) => {
    for (const [width, quality] of [[1024, 0.8], [800, 0.7], [640, 0.6]] as const) {
      const images = await Promise.all(
        list.map(async (p) => ({ data: await blobToBase64(await compressImage(p.blob, width, quality)), mediaType: 'image/jpeg' })),
      )
      if (images.reduce((n, i) => n + i.data.length, 0) <= MAX_TOTAL_BASE64) return images
    }
    return null
  }

  // A photo, a description, or both.
  const canEstimate = photos.length > 0 || note.trim().length >= 3

  const analyze = async () => {
    if (!canEstimate) return
    setStep('analyzing')
    setSheetError(null)
    try {
      const images = photos.length
        ? await encodePhotos(photos).catch((e) => {
            console.error('[MealTracker] photo could not be prepared', e)
            return null
          })
        : []
      if (!images) {
        setSheetError(ERRORS.bad_image)
        setStep('photo')
        return
      }
      const res = await apiPost('/api/nutrition/meals/analyze', { images, note, time: clockTime() })
      const data: Record<string, unknown> = (await readJson(res)) ?? {}
      if (!res.ok || !Array.isArray(data.items)) {
        const error = typeof data.error === 'string' ? data.error : ''
        if (error === 'consent_required') {
          setConsented(false)
          setStep('consent')
          return
        }
        const message = typeof data.message === 'string' && data.message ? ` ${data.message}` : ''
        setSheetError(error === 'not_food' ? `That doesn't look like food.${message}` : ERRORS[error] ?? ERRORS.failed)
        setStep('photo')
        hapticNotify('error')
        return
      }
      const name = typeof data.name === 'string' ? data.name : ''
      // A meal already in My meals keeps the tab it's in; a new one takes the
      // estimate's suggestion, or the time of day.
      const match = saved.find((m) => m.name.toLowerCase() === cleanMealName(name).toLowerCase())
      setDraft({
        name,
        items: data.items,
        confidence: data.confidence === 'high' || data.confidence === 'low' ? data.confidence : 'medium',
        assumptions: typeof data.assumptions === 'string' ? data.assumptions : '',
        save: true,
        category: match ? categoryOf(match) : cleanCategory(data.category) ?? categoryFor(),
      })
      if (typeof data.photosLeft === 'number') setPhotosLeft(data.photosLeft)
      setStep('review')
      hapticNotify('success')
    } catch (e) {
      console.error('[MealTracker] analyze failed', e)
      setSheetError(ERRORS.failed)
      setStep('photo')
    }
  }

  const upsertSaved = (meal: SavedMeal | null | undefined) => {
    if (!meal?.id) return
    setSaved((list) => [meal, ...list.filter((m) => m.id !== meal.id)])
  }

  // The app can sit open past midnight, so each log goes against the device's
  // day at the moment it's made. On a new day the page moves to that day and
  // reloads it, which brings in the meal just logged. load runs here as well
  // as from the effect in case the day had already rolled over mid-request.
  const showLogged = (loggedOn: string, log: MealLog) => {
    if (loggedOn === day) {
      setLogs((list) => [...list, log])
      return
    }
    setDay(loggedOn)
    load(loggedOn)
  }

  const logDraft = async () => {
    if (!draft) return
    const items = itemsToLog(draft.items)
    if (!draft.name.trim() || items.length === 0) return
    const today = localDay()
    setSaving(true)
    setSheetError(null)
    try {
      const res = await apiPost('/api/nutrition/meals', {
        day: today,
        name: draft.name,
        items,
        source: 'ai',
        save: draft.save,
        ...(draft.save ? { category: draft.category } : {}),
      })
      const data = await readJson(res)
      const log = data?.log as MealLog | undefined
      if (!res.ok || !log?.id) throw new Error(String(res.status))
      showLogged(today, log)
      upsertSaved(data?.saved as SavedMeal | null | undefined)
      hapticNotify('success')
      closeSheet()
    } catch {
      setSheetError(ERRORS.save_failed)
      hapticNotify('error')
    } finally {
      setSaving(false)
    }
  }

  const tick = async (meal: SavedMeal) => {
    if (inFlight.current.has(meal.id)) return
    inFlight.current.add(meal.id)
    setBusyIds(new Set(inFlight.current))
    const today = localDay()
    try {
      const res = await apiPost('/api/nutrition/meals', { day: today, savedMealId: meal.id })
      const data = await readJson(res)
      const log = data?.log as MealLog | undefined
      if (!res.ok || !log?.id) throw new Error(String(res.status))
      showLogged(today, log)
      upsertSaved(data?.saved as SavedMeal | null | undefined)
      setJustLogged(meal.id)
      setTimeout(() => setJustLogged((id) => (id === meal.id ? null : id)), 1500)
      hapticNotify('success')
    } catch {
      hapticNotify('error')
      alert(ERRORS.save_failed)
    } finally {
      inFlight.current.delete(meal.id)
      setBusyIds(new Set(inFlight.current))
    }
  }

  // On a failed delete only the removed row goes back, so anything logged or
  // removed in the meantime isn't undone.
  const removeLog = async (log: MealLog) => {
    const index = logs.findIndex((l) => l.id === log.id)
    setLogs((list) => list.filter((l) => l.id !== log.id))
    const res = await apiDelete(`/api/nutrition/meals/${log.id}`).catch(() => null)
    if (!res?.ok || !(await readJson(res))) setLogs((list) => putBack(list, log, index))
  }

  const removeSaved = async (meal: SavedMeal) => {
    if (!window.confirm(`Remove "${meal.name}" from My meals? Days you already logged it stay as they are.`)) return
    const index = saved.findIndex((m) => m.id === meal.id)
    setSaved((list) => list.filter((m) => m.id !== meal.id))
    const res = await apiDelete(`/api/nutrition/saved-meals/${meal.id}`).catch(() => null)
    if (!res?.ok || !(await readJson(res))) setSaved((list) => putBack(list, meal, index))
  }

  // Moving a meal to another tab shows straight away; a failed save puts it back.
  const moveSaved = async (meal: SavedMeal, category: MealCategory) => {
    const before = meal.category ?? null
    if (categoryOf(meal) === category) return
    const setCategory = (value: string | null) =>
      setSaved((list) => list.map((m) => (m.id === meal.id ? { ...m, category: value } : m)))
    setCategory(category)
    hapticNotify('success')
    const res = await apiPatch(`/api/nutrition/saved-meals/${meal.id}`, { category }).catch(() => null)
    if (!res?.ok || !(await readJson(res))) {
      setCategory(before)
      hapticNotify('error')
      alert(ERRORS.save_failed)
    }
  }

  const updateItem = (index: number, patch: Partial<Item>) => {
    setDraft((d) => d && { ...d, items: d.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) })
  }

  // The server updates a saved meal with the same name rather than adding a
  // second one, matched the same way, so the review step says so first.
  const draftKey = draft ? cleanMealName(draft.name).toLowerCase() : ''
  const updatesSaved = draftKey !== '' && saved.some((m) => m.name.toLowerCase() === draftKey)

  // My meals by tab. Until a tab is picked by hand, an empty time-of-day tab
  // falls back to All, so the list never opens empty.
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: saved.length, breakfast: 0, lunch: 0, dinner: 0, snack: 0 }
    for (const m of saved) c[categoryOf(m)] += 1
    return c
  }, [saved])
  const shownTab: Tab = !tabPicked && tab !== 'all' && counts[tab] === 0 ? 'all' : tab
  const shownMeals = shownTab === 'all' ? saved : saved.filter((m) => categoryOf(m) === shownTab)

  if (status === 'error') {
    return (
      <section className="rounded-3xl bg-white/[0.075] p-5 text-zinc-400 text-sm">
        <p>Meal tracking didn&apos;t load. Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => {
            setStatus('loading')
            load(day)
          }}
          className="mt-3 rounded-xl bg-white/10 px-4 py-2 text-sm font-medium text-white"
        >
          Try again
        </button>
      </section>
    )
  }

  return (
    <>
      {/* One column on a phone. On a laptop: today on the left, saved meals
          and past days on the right. */}
      <div className="space-y-8 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-10 lg:items-start">
      <div className="space-y-8">
      <section>
        {status === 'loading' ? (
          <div className="h-[206px] flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-zinc-600 animate-spin" />
          </div>
        ) : target && target.calories > 0 ? (
          <RemainingView eaten={eaten} target={target} />
        ) : (
          <EatenOnlyView eaten={eaten} />
        )}

        <div className="mt-6 flex gap-2.5">
          <button
            onClick={openAdd}
            disabled={status !== 'ready'}
            className="flex-1 h-14 flex items-center justify-center gap-2 bg-yellow-400 text-black rounded-full font-semibold text-[17px] active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            <Camera className="w-5 h-5" />
            Add a meal
          </button>
          {status === 'ready' && saved.length > 0 && (
            <a
              href="#my-meals"
              aria-label="My meals"
              className="w-14 h-14 shrink-0 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95 transition-transform"
            >
              <History className="w-5 h-5" />
            </a>
          )}
        </div>
      </section>

      {status === 'ready' && logs.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between px-1 mb-3">
            <h3 className="text-[17px] font-semibold text-white">Eaten today</h3>
            <span className="text-sm text-zinc-400 tabular-nums">{r(eaten.calories).toLocaleString()} cal</span>
          </div>
          <ul className="space-y-2">
            {logs.map((log) => {
              const key = `log:${log.id}`
              return (
                <li key={log.id} className="rounded-2xl bg-white/[0.075] pl-4 pr-2">
                  <div className="flex items-center gap-3">
                    <MealToggle meal={log} panelId={key} open={openMeal === key} onToggle={() => toggleMeal(key)} className="py-3.5" />
                    <button
                      onClick={() => removeLog(log)}
                      aria-label={`Remove ${log.name}`}
                      className="p-2.5 text-zinc-600 hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <MealDetails meal={log} panelId={key} open={openMeal === key} footnote={loggedAt(log.created_at)} className="pr-2" />
                </li>
              )
            })}
          </ul>
        </section>
      )}

      </div>

      <div className="space-y-8">
      {status === 'ready' && (
        <section id="my-meals" className="scroll-mt-20">
          <div className="flex items-baseline justify-between px-1 mb-3">
            <h3 className="text-[17px] font-semibold text-white">My meals</h3>
            {saved.length > 0 && <span className="text-zinc-500 text-[13px]">Tap + to log it again</span>}
          </div>
          {saved.length > 0 && (
            <div role="tablist" aria-label="My meals by meal" className="grid grid-cols-5 p-1 mb-3 bg-white/10 rounded-full">
              {TABS.map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={shownTab === t}
                  aria-label={`${t === 'all' ? 'All' : CATEGORY_LABEL[t]}, ${counts[t]} ${counts[t] === 1 ? 'meal' : 'meals'}`}
                  onClick={() => pickTab(t)}
                  className={`h-9 min-w-0 px-1 rounded-full text-[13px] font-semibold truncate transition-colors active:scale-95 ${
                    shownTab === t ? 'bg-yellow-400 text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {t === 'all' ? 'All' : CATEGORY_LABEL[t]}
                </button>
              ))}
            </div>
          )}
          {saved.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.075] p-4 text-zinc-500 text-sm">
              Meals you log are saved here, so next time it&apos;s one tap.
            </div>
          ) : shownMeals.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.075] p-4 text-zinc-500 text-sm">
              Nothing under {shownTab === 'all' ? 'All' : CATEGORY_LABEL[shownTab]} yet. Open any meal to move it here.
            </div>
          ) : (
            <ul className="rounded-3xl bg-white/[0.075] divide-y divide-white/10">
              {shownMeals.map((meal) => {
                const key = `saved:${meal.id}`
                return (
                  <li key={meal.id} className="pl-4 pr-3">
                    <div className="flex items-center gap-2">
                      <MealToggle meal={meal} panelId={key} open={openMeal === key} onToggle={() => toggleMeal(key)} className="py-3" />
                      <button
                        onClick={() => removeSaved(meal)}
                        aria-label={`Remove ${meal.name} from My meals`}
                        className="p-2 text-zinc-600 hover:text-red-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => tick(meal)}
                        disabled={busyIds.has(meal.id)}
                        aria-label={`Log ${meal.name} today`}
                        className="w-10 h-10 rounded-full bg-yellow-400 text-black flex items-center justify-center active:scale-95 transition-transform disabled:opacity-60"
                      >
                        {busyIds.has(meal.id) ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : justLogged === meal.id ? (
                          <Check className="w-5 h-5" strokeWidth={2.6} />
                        ) : (
                          <Plus className="w-5 h-5" strokeWidth={2.4} />
                        )}
                      </button>
                    </div>
                    <MealDetails meal={meal} panelId={key} open={openMeal === key} footnote={timesLogged(meal.times_logged)} className="pr-1">
                      <CategoryPicker label="Category" value={categoryOf(meal)} onChange={(c) => moveSaved(meal, c)} />
                    </MealDetails>
                  </li>
                )
              })}
            </ul>
          )}

          {consented && (
            <p className="text-zinc-500 text-[13px] mt-3 px-1">
              Meal estimates are on. CMPD doesn&apos;t keep your photos or descriptions.
              {photosLeft !== null && photosLeft < 10 && ` ${photosLeft} left today.`}{' '}
              <button onClick={turnOff} className="underline hover:text-zinc-300">Turn off</button>
            </p>
          )}
        </section>
      )}

      {status === 'ready' && <NutritionCalendar target={target} today={day} todayLogs={logs} />}
      </div>
      </div>

      {step !== 'closed' && (
        <div
          className="fixed inset-0 m-0 z-[60] bg-black/45 backdrop-blur-md flex items-end sm:items-center justify-center"
          onClick={step === 'analyzing' || saving ? undefined : closeSheet}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full sm:max-w-lg max-h-[92svh] overflow-y-auto bg-[rgba(24,24,24,0.85)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-[34px] sm:rounded-[34px] p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[19px] font-semibold text-white">
                {step === 'consent' ? 'Meal estimates and AI' : step === 'review' ? 'Check and log' : 'Add a meal'}
              </h2>
              {step !== 'analyzing' && !saving && (
                <button onClick={closeSheet} aria-label="Close" className="p-2 -mr-2 text-zinc-500 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            {step === 'consent' && (
              <div className="space-y-4">
                <p className="text-zinc-300 text-sm leading-relaxed">
                  To estimate a meal, your photos, anything you type about it and the time you log it are
                  sent to Anthropic, the company behind the Claude AI model, to work out that one meal. CMPD
                  keeps only the meal name and the numbers, never the photos or what you typed.
                </p>
                <p className="text-zinc-400 text-sm leading-relaxed">
                  Estimates can be off, so check them before you log. You can turn this off any time.{' '}
                  <Link href="/privacy" className="text-yellow-400 underline">Privacy policy</Link>
                </p>
                {sheetError && <p className="text-red-400 text-sm">{sheetError}</p>}
                <div className="flex gap-3 pt-1">
                  <button onClick={closeSheet} className="flex-1 h-12 rounded-full bg-white/10 text-white font-medium">
                    Not now
                  </button>
                  <button
                    onClick={allow}
                    disabled={saving}
                    className="flex-1 h-12 rounded-full bg-yellow-400 text-black font-semibold disabled:opacity-60"
                  >
                    {saving ? 'Saving' : 'Allow'}
                  </button>
                </div>
              </div>
            )}

            {(step === 'photo' || step === 'analyzing') && (
              <div className="space-y-4">
                {photos.length === 0 ? (
                  <button
                    onClick={addPhoto}
                    disabled={step === 'analyzing'}
                    className="w-full h-32 rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.04] flex flex-col items-center justify-center gap-2 text-zinc-400 hover:border-yellow-400/50 hover:text-yellow-400"
                  >
                    <ImagePlus className="w-8 h-8" />
                    <span className="font-medium">Take or choose a photo</span>
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {photos.map((p, i) => (
                      <div key={p.url} className="relative aspect-square rounded-2xl overflow-hidden bg-white/[0.075]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={`Meal photo ${i + 1}`} className="w-full h-full object-cover" />
                        {step === 'photo' && (
                          <button
                            onClick={() => removePhoto(p.url)}
                            aria-label={`Remove photo ${i + 1}`}
                            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                    {step === 'photo' && photos.length < MAX_PHOTOS && (
                      <button
                        onClick={addPhoto}
                        className="aspect-square rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.04] flex flex-col items-center justify-center gap-1 text-zinc-400 hover:border-yellow-400/50 hover:text-yellow-400"
                      >
                        <ImagePlus className="w-6 h-6" />
                        <span className="text-sm font-medium">Add photo</span>
                      </button>
                    )}
                  </div>
                )}
                <p className="text-zinc-500 text-[13px] -mt-2">
                  {photos.length === 0
                    ? 'Or skip the photo and describe what you ate below.'
                    : `Up to ${MAX_PHOTOS} photos of the same meal, like the plate, a side and the packet's label.`}
                </p>

                <label className="block">
                  <span className="text-zinc-400 text-sm">{photos.length === 0 ? 'Describe it' : 'Note (optional)'}</span>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(clip(e.target.value, 500))}
                    disabled={step === 'analyzing'}
                    rows={3}
                    placeholder={
                      photos.length === 0
                        ? 'What you ate and roughly how much. 2 eggs on sourdough with butter, and a flat white...'
                        : "Anything the photos can't show. Cooked in olive oil, half portion, rice and chicken mixed with satay sauce..."
                    }
                    className="mt-1.5 w-full bg-white/10 rounded-2xl px-4 py-3 text-base text-white placeholder:text-zinc-500 resize-none outline-none focus:ring-2 focus:ring-yellow-400"
                  />
                </label>

                {sheetError && <p className="text-red-400 text-sm">{sheetError}</p>}

                <button
                  onClick={analyze}
                  disabled={!canEstimate || step === 'analyzing'}
                  className="w-full h-14 flex items-center justify-center gap-2 bg-yellow-400 text-black rounded-full font-semibold text-[17px] disabled:opacity-50"
                >
                  {step === 'analyzing' ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Working out your meal
                    </>
                  ) : (
                    'Estimate this meal'
                  )}
                </button>
                {step === 'analyzing' && (
                  <p className="text-zinc-500 text-[13px] text-center">This usually takes 10 to 20 seconds.</p>
                )}
              </div>
            )}

            {step === 'review' && draft && (
              <div className="space-y-4">
                <label className="block">
                  <span className="text-zinc-400 text-sm">Meal name</span>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: clip(e.target.value, 120) })}
                    className="mt-1.5 w-full h-12 bg-white/10 rounded-2xl px-4 text-base text-white outline-none focus:ring-2 focus:ring-yellow-400"
                  />
                </label>

                <div className="space-y-3">
                  {draft.items.map((item, index) => (
                    <div key={index} className="bg-white/[0.075] rounded-2xl p-3.5">
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <input
                            value={item.name}
                            onChange={(e) => updateItem(index, { name: clip(e.target.value, 80) })}
                            placeholder="Food"
                            className="w-full bg-transparent text-base text-white font-medium focus:outline-none"
                          />
                          <input
                            value={item.portion}
                            onChange={(e) => updateItem(index, { portion: clip(e.target.value, 80) })}
                            placeholder="Portion"
                            className="w-full bg-transparent text-sm text-zinc-500 focus:outline-none"
                          />
                        </div>
                        <button
                          onClick={() => setDraft({ ...draft, items: draft.items.filter((_, i) => i !== index) })}
                          aria-label={`Remove ${item.name || 'item'}`}
                          className="p-1 text-zinc-600 hover:text-red-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-2 mt-2">
                        <NumberField label="cal" value={item.calories} onChange={(n) => updateItem(index, { calories: n })} />
                        <NumberField label="P g" value={item.protein} onChange={(n) => updateItem(index, { protein: n })} />
                        <NumberField label="C g" value={item.carbs} onChange={(n) => updateItem(index, { carbs: n })} />
                        <NumberField label="F g" value={item.fats} onChange={(n) => updateItem(index, { fats: n })} />
                      </div>
                    </div>
                  ))}
                  {draft.items.length < MAX_ITEMS && (
                    <button
                      onClick={() =>
                        setDraft({
                          ...draft,
                          items: [...draft.items, { name: '', portion: '', calories: 0, protein: 0, carbs: 0, fats: 0 }],
                        })
                      }
                      className="text-yellow-400 text-sm flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" /> Add an item
                    </button>
                  )}
                </div>

                <div className="bg-white/10 rounded-2xl px-4 py-3 flex items-center justify-between">
                  <span className="text-zinc-400 text-sm">Total</span>
                  <span className="text-white font-semibold tabular-nums text-sm">{macroLine(draftTotals)}</span>
                </div>

                {(draft.assumptions || draft.confidence !== 'high') && (
                  <p className="text-zinc-400 text-sm leading-relaxed">
                    {draft.confidence !== 'high' && (
                      <span className="text-yellow-400">
                        {draft.confidence === 'low' ? 'Rough estimate. ' : 'Portions are a guess. '}
                      </span>
                    )}
                    {draft.assumptions}
                  </p>
                )}
                <p className="text-zinc-500 text-[13px]">AI estimate. Check the numbers before you log.</p>

                <label className="flex items-center gap-3 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={draft.save}
                    onChange={(e) => setDraft({ ...draft, save: e.target.checked })}
                    className="w-5 h-5 accent-yellow-400"
                  />
                  Save to My meals for next time
                </label>
                {draft.save && updatesSaved && (
                  <p className="text-zinc-500 text-[13px] -mt-2 pl-8">Updates your saved meal with this name.</p>
                )}
                {draft.save && (
                  <CategoryPicker label="Save under" value={draft.category} onChange={(category) => setDraft({ ...draft, category })} />
                )}

                {sheetError && <p className="text-red-400 text-sm">{sheetError}</p>}

                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setDraft(null)
                      setStep('photo')
                    }}
                    disabled={saving}
                    className="flex-1 h-14 rounded-full bg-white/10 text-white font-medium disabled:opacity-60"
                  >
                    {photos.length ? 'Retake' : 'Edit'}
                  </button>
                  <button
                    onClick={logDraft}
                    disabled={saving || !draft.name.trim() || draft.items.length === 0}
                    className="flex-[2] h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] disabled:opacity-50"
                  >
                    {saving ? 'Logging' : 'Log meal'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/** Breakfast, Lunch, Dinner, Snacks: where a meal sits in My meals. */
function CategoryPicker({ label, value, onChange }: { label: string; value: MealCategory; onChange: (c: MealCategory) => void }) {
  return (
    <div className="mt-3">
      <p className="text-zinc-400 text-[13px] mb-2">{label}</p>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-4 gap-1.5">
        {MEAL_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            onClick={() => onChange(c)}
            className={`h-9 rounded-full text-[13px] font-semibold transition-colors active:scale-95 ${
              value === c ? 'bg-yellow-400 text-black' : 'bg-white/10 text-zinc-300 hover:text-white'
            }`}
          >
            {CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
    </div>
  )
}

function timesLogged(n: number): string {
  return n > 1 ? `Logged ${n} times` : n === 1 ? 'Logged once' : ''
}

function CalorieRing({ percent, children }: { percent: number; children: React.ReactNode }) {
  const size = 206
  const stroke = 16
  const radius = (size - stroke) / 2
  const c = 2 * Math.PI * radius
  const p = Math.max(0, Math.min(100, percent))
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={stroke} />
        {p > 0 && <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#facc15"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(c * p) / 100} ${c}`}
        />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}

function RemainingView({ eaten, target }: { eaten: Macros; target: Macros }) {
  const left = r(target.calories - eaten.calories)
  return (
    <>
      <CalorieRing percent={(eaten.calories / target.calories) * 100}>
        <span className={`text-[42px] font-extrabold tracking-tight tabular-nums leading-none ${left < 0 ? 'text-red-400' : 'text-white'}`}>
          {Math.abs(left).toLocaleString()}
        </span>
        <span className="text-sm text-zinc-400 mt-2 tabular-nums">
          {left < 0 ? `over ${r(target.calories).toLocaleString()}` : `left of ${r(target.calories).toLocaleString()}`}
        </span>
      </CalorieRing>
      <div className="grid grid-cols-3 gap-3.5 mt-7 px-2">
        <MacroLeft label="protein" eaten={eaten.protein} target={target.protein} />
        <MacroLeft label="carbs" eaten={eaten.carbs} target={target.carbs} />
        <MacroLeft label="fat" eaten={eaten.fats} target={target.fats} />
      </div>
    </>
  )
}

function MacroLeft({ label, eaten, target }: { label: string; eaten: number; target: number }) {
  const left = r(target - eaten)
  const pct = target > 0 ? Math.min(100, (eaten / target) * 100) : 0
  return (
    <div>
      <div className="h-[5px] bg-white/10 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${left < 0 ? 'bg-red-400' : 'bg-yellow-400'}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="text-[19px] font-bold text-white tabular-nums mt-2.5">{Math.abs(left)} g</div>
      <p className="text-[13px] text-zinc-400">{label} {left < 0 ? 'over' : 'left'}</p>
    </div>
  )
}

function EatenOnlyView({ eaten }: { eaten: Macros }) {
  return (
    <div className="text-center py-4">
      <div className="text-[42px] font-extrabold tracking-tight text-white tabular-nums leading-none">{r(eaten.calories).toLocaleString()}</div>
      <p className="text-zinc-400 text-sm mt-2">calories eaten today</p>
      <p className="text-zinc-500 text-[13px] mt-2 tabular-nums">
        Protein {r(eaten.protein)} g, carbs {r(eaten.carbs)} g, fat {r(eaten.fats)} g
      </p>
      <Link href="/nutrition/calculator" className="text-yellow-400 text-sm mt-3 inline-block">
        Create a plan to see what&apos;s left
      </Link>
    </div>
  )
}

/**
 * A number input that can be cleared while typing. A plain controlled
 * type="number" bound to a number snaps an emptied field back to 0.
 * text-base keeps it at 16px so iOS doesn't zoom the page on focus.
 */
function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  // Follow a new value from outside (an estimate, a removed item) unless the
  // text already says it, so typing "1." isn't rewritten to "1".
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    setPrevValue(value)
    if (Number(text || 0) !== value) setText(String(value))
  }
  return (
    <label className="block">
      <input
        type="text"
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          const cleaned = e.target.value.replace(/[^0-9.]/g, '')
          setText(cleaned)
          const n = parseFloat(cleaned)
          onChange(Number.isFinite(n) ? n : 0)
        }}
        className="w-full bg-white/10 rounded-xl px-2 py-2 text-base text-white text-center tabular-nums outline-none focus:ring-2 focus:ring-yellow-400"
      />
      <span className="block text-center text-zinc-500 text-[12.5px] mt-1">{label}</span>
    </label>
  )
}
