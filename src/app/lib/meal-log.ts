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
// The daily target each meal was logged against, for the calendar. Needs
// migration 20261217_meal_log_targets.sql.
export const HISTORY_LOG_COLUMNS = `${MEAL_LOG_COLUMNS}, target_calories, target_protein, target_carbs, target_fats`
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

export type DailyTarget = { calories: number; protein: number; carbs: number; fats: number }

type PlanRow = {
  created_by_type: string | null
  custom_calories: number | null
  custom_protein: number | null
  custom_carbs: number | null
  custom_fats: number | null
  nutrition_plans: { calories: number | null; protein: number | null; carbs: number | null; fats: number | null }
    | { calories: number | null; protein: number | null; carbs: number | null; fats: number | null }[] | null
}

/** The active daily target, coach's plan first, or null when there isn't one. */
function planTarget(rows: PlanRow[] | null): DailyTarget | null {
  if (!rows?.length) return null
  const row = rows.find((r) => r.created_by_type === 'trainer') ?? rows.find((r) => r.created_by_type === 'client')
  if (!row) return null
  const base = Array.isArray(row.nutrition_plans) ? row.nutrition_plans[0] : row.nutrition_plans
  const calories = Number(row.custom_calories || base?.calories || 0)
  if (!calories) return null
  return {
    calories,
    protein: Number(row.custom_protein || base?.protein || 0),
    carbs: Number(row.custom_carbs || base?.carbs || 0),
    fats: Number(row.custom_fats || base?.fats || 0),
  }
}

/**
 * The caller's daily target right now. Same rule as the nutrition page: the
 * coach's plan wins over the client's own. Null when there's no plan, or when
 * the lookup fails (a meal still logs; it just carries no target).
 */
export async function loadTarget(admin: SupabaseClient, userId: string): Promise<DailyTarget | null> {
  try {
    const { data, error } = await admin.from('client_nutrition')
      .select('created_by_type, custom_calories, custom_protein, custom_carbs, custom_fats, nutrition_plans (calories, protein, carbs, fats)')
      .eq('client_id', userId).eq('is_active', true)
    if (error) throw new Error(error.message)
    return planTarget(data as PlanRow[] | null)
  } catch (err) {
    // Never rejects: the meal routes start this early and may not wait for it.
    console.error('[meal-log] target lookup failed:', err instanceof Error ? err.message : err)
    return null
  }
}

/** The target columns for a new meal_logs row, so the calendar can judge the day against the plan it had. */
export function targetColumns(target: DailyTarget | null) {
  // Kept inside the columns' range, so an odd plan value can never stop a meal logging.
  const grams = (n: number) => Math.min(99_999, Math.max(0, Math.round(n * 10) / 10))
  return {
    target_calories: target ? Math.min(1_000_000, Math.max(0, Math.round(target.calories))) : null,
    target_protein: target ? grams(target.protein) : null,
    target_carbs: target ? grams(target.carbs) : null,
    target_fats: target ? grams(target.fats) : null,
  }
}

/** A history row's stored target, or null for a meal logged before targets were kept (or with no plan). */
export function storedTarget(row: Record<string, unknown>): DailyTarget | null {
  const calories = Number(row.target_calories ?? 0)
  if (!calories) return null
  return {
    calories,
    protein: Number(row.target_protein ?? 0),
    carbs: Number(row.target_carbs ?? 0),
    fats: Number(row.target_fats ?? 0),
  }
}
