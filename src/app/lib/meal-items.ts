/**
 * Pure helpers for meal items, shared by the /api/nutrition/* routes and the
 * MealTracker client, so the Total the client shows is worked out exactly the
 * way the server works out what it stores. Nothing here touches the server.
 */

export type MealItem = {
  name: string
  portion: string
  calories: number
  protein: number
  carbs: number
  fats: number
}

export type MacroTotals = {
  calories: number
  protein: number
  carbs: number
  fats: number
}

export const MAX_ITEMS = 20

/** Cuts by code point, so an emoji or other astral character is never split in half. */
export function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join('')
}

function clampNumber(value: unknown, max: number, decimals: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  const f = 10 ** decimals
  return Math.min(Math.round(n * f) / f, max)
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? clip(value.replace(/\s+/g, ' ').trim(), max) : ''
}

/** Accepts items from the client or the model and returns a safe, bounded list. */
export function cleanItems(raw: unknown): MealItem[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, MAX_ITEMS).flatMap((r): MealItem[] => {
    if (!r || typeof r !== 'object') return []
    const o = r as Record<string, unknown>
    const name = cleanText(o.name, 80)
    if (!name) return []
    return [{
      name,
      portion: cleanText(o.portion, 80),
      calories: clampNumber(o.calories, 5000, 0),
      protein: clampNumber(o.protein, 1000, 1),
      carbs: clampNumber(o.carbs, 1000, 1),
      fats: clampNumber(o.fats, 1000, 1),
    }]
  })
}

export function cleanMealName(value: unknown): string {
  return cleanText(value, 120)
}

export function sumItems(items: MealItem[]): MacroTotals {
  const t = items.reduce(
    (acc, i) => ({
      calories: acc.calories + i.calories,
      protein: acc.protein + i.protein,
      carbs: acc.carbs + i.carbs,
      fats: acc.fats + i.fats,
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 },
  )
  return {
    calories: Math.min(Math.round(t.calories), 10000),
    protein: Math.min(Math.round(t.protein * 10) / 10, 2000),
    carbs: Math.min(Math.round(t.carbs * 10) / 10, 2000),
    fats: Math.min(Math.round(t.fats * 10) / 10, 2000),
  }
}

/**
 * My meals categories (Louis, 17 Dec 2026): every saved meal sits under one
 * of these, as tabs. "snack" shows as Snacks.
 */
export const MEAL_CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealCategory = (typeof MEAL_CATEGORIES)[number]
export const CATEGORY_LABEL: Record<MealCategory, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
}

export function cleanCategory(value: unknown): MealCategory | null {
  return MEAL_CATEGORIES.find((c) => c === value) ?? null
}

/**
 * The meal for a time of day, in minutes after midnight: breakfast 4:00 to
 * 10:30, lunch to 2:30 pm, a snack to 5 pm, dinner to 9 pm, then snacks
 * overnight. The migration that sorted the meals saved before categories
 * existed uses the same bands (20261217_saved_meal_categories.sql).
 */
export function categoryAt(minutes: number): MealCategory {
  if (minutes >= 240 && minutes < 630) return 'breakfast'
  if (minutes >= 630 && minutes < 870) return 'lunch'
  if (minutes >= 1020 && minutes < 1260) return 'dinner'
  return 'snack'
}

/**
 * The meal for a moment: on the device's own clock, or in an IANA timezone
 * when one is given (the server, from the profile). An unknown timezone
 * falls back to Adelaide, the app's default.
 */
export function categoryFor(date: Date = new Date(), timeZone?: string | null): MealCategory {
  if (!timeZone) return categoryAt(date.getHours() * 60 + date.getMinutes())
  for (const zone of [timeZone, 'Australia/Adelaide']) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(date)
      const hour = Number(parts.find((p) => p.type === 'hour')?.value)
      const minute = Number(parts.find((p) => p.type === 'minute')?.value)
      if (Number.isFinite(hour) && Number.isFinite(minute)) return categoryAt(hour * 60 + minute)
    } catch {
      // an invalid timezone name: try the default
    }
  }
  return 'snack'
}
