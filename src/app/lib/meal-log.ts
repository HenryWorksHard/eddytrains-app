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

// The item helpers are pure and shared with the client, so they live in
// meal-items; re-exported here so the routes keep one import.
export { cleanCategory, cleanItems, cleanMealName, sumItems, type MacroTotals, type MealCategory, type MealItem } from '@/app/lib/meal-items'

/** Photos sent to the model per client per rolling 24 hours. */
export const DAILY_PHOTO_LIMIT = 25

/** The meal_logs columns the app reads, for the day view and the history. */
export const MEAL_LOG_COLUMNS = 'id, logged_on, name, calories, protein, carbs, fats, items, source, saved_meal_id, created_at'
// category needs migration 20261217_saved_meal_categories.sql.
export const SAVED_MEAL_COLUMNS = 'id, name, category, calories, protein, carbs, fats, items, times_logged, last_logged_at'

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
  /** IANA timezone from the profile, or null; used to put a meal saved without a category under the right one. */
  timezone: string | null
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
    .select('can_access_nutrition, ai_meal_consent_at, timezone')
    .eq('id', ctx.userId)
    .single()

  if (error || !profile) {
    console.error('[meal-log] profile lookup failed:', error?.message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
  if (!profile.can_access_nutrition) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  return { userId: ctx.userId, admin, consentedAt: profile.ai_meal_consent_at ?? null, timezone: profile.timezone ?? null }
}

/** YYYY-MM-DD from the device, sanity-checked so a bad clock can't write junk. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const t = Date.parse(`${value}T00:00:00Z`)
  if (Number.isNaN(t)) return null
  // Date.parse rolls 2026-02-31 over to 3 March, so the date has to come back
  // out unchanged to be a real one.
  if (new Date(t).toISOString().slice(0, 10) !== value) return null
  const days = (t - Date.now()) / 86_400_000
  // Any timezone on earth is within a day of UTC; allow a year of history.
  if (days > 2 || days < -366) return null
  return value
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

/** The request's JSON body if it is an object, else null (a 400 for the caller). */
export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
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
