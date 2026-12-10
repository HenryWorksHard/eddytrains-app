import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { getAuthContext } from '@/app/lib/auth-guard'

/**
 * Shared server-side pieces for the meal log (/api/nutrition/*).
 *
 * The meal tables are RLS-on with no policies, so every read and write goes
 * through these routes with the service role, always filtered on the caller's
 * own client_id. Nothing here is safe to import into a client component.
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

/** Photos sent to the model per client per rolling 24 hours. */
export const DAILY_PHOTO_LIMIT = 25

const MAX_ITEMS = 20

function adminClient(): SupabaseClient {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
}

export type MealLogCaller = {
  userId: string
  admin: SupabaseClient
  consentedAt: string | null
}

/**
 * Resolves the caller (cookie or the native app's X-Supabase-Auth header) and
 * checks they have nutrition access. Returns a ready response on failure.
 */
export async function requireMealLogCaller(): Promise<MealLogCaller | NextResponse> {
  const ctx = await getAuthContext()
  if (!ctx) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const admin = adminClient()
  const { data: profile, error } = await admin
    .from('profiles')
    .select('can_access_nutrition, ai_meal_consent_at')
    .eq('id', ctx.userId)
    .single()

  if (error || !profile) {
    console.error('[meal-log] profile lookup failed:', error?.message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
  if (!profile.can_access_nutrition) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  return { userId: ctx.userId, admin, consentedAt: profile.ai_meal_consent_at ?? null }
}

/** YYYY-MM-DD from the device, sanity-checked so a bad clock can't write junk. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const t = Date.parse(`${value}T00:00:00Z`)
  if (Number.isNaN(t)) return null
  const days = (t - Date.now()) / 86_400_000
  // Any timezone on earth is within a day of UTC; allow a year of history.
  if (days > 2 || days < -366) return null
  return value
}

function clampNumber(value: unknown, max: number, decimals: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  const f = 10 ** decimals
  return Math.min(Math.round(n * f) / f, max)
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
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

/** Postgres numeric comes back as a string; the UI wants numbers. */
export function toMealRow<T extends Record<string, unknown>>(row: T) {
  return {
    ...row,
    calories: Number(row.calories ?? 0),
    protein: Number(row.protein ?? 0),
    carbs: Number(row.carbs ?? 0),
    fats: Number(row.fats ?? 0),
  }
}
