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
