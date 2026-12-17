import { NextRequest, NextResponse } from 'next/server'
import {
  DAILY_PHOTO_LIMIT,
  MEAL_LOG_COLUMNS as LOG_COLUMNS,
  SAVED_MEAL_COLUMNS as SAVED_COLUMNS,
  cleanCategory,
  cleanItems,
  cleanMealName,
  parseDay,
  readBody,
  requireMealLogCaller,
  sumItems,
  toMealRow,
} from '@/app/lib/meal-log'
import { categoryFor } from '@/app/lib/meal-items'

/**
 * GET /api/nutrition/meals?day=YYYY-MM-DD
 *
 * The day's logged meals, the caller's saved meals, whether they have allowed
 * photo analysis, and how many photos they have left in the rolling 24 hours.
 */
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
function planTarget(rows: PlanRow[] | null) {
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

export async function GET(request: NextRequest) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller
  const { admin, userId } = caller

  const day = parseDay(request.nextUrl.searchParams.get('day'))
  if (!day) return NextResponse.json({ error: 'bad_day' }, { status: 400 })

  const since = new Date(Date.now() - 86_400_000).toISOString()
  const [logs, saved, used, plans] = await Promise.all([
    admin.from('meal_logs').select(LOG_COLUMNS)
      .eq('client_id', userId).eq('logged_on', day)
      .order('created_at', { ascending: true }),
    admin.from('saved_meals').select(SAVED_COLUMNS)
      .eq('client_id', userId)
      .order('last_logged_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      // All of them, for the category tabs (was 100 before categories).
      .limit(500),
    admin.from('meal_ai_requests').select('id', { count: 'exact', head: true })
      .eq('client_id', userId).gte('created_at', since),
    // The daily target, for screens other than /nutrition (the home tile).
    // Same rule as the nutrition page: the coach's plan wins over the client's own.
    admin.from('client_nutrition')
      .select('created_by_type, custom_calories, custom_protein, custom_carbs, custom_fats, nutrition_plans (calories, protein, carbs, fats)')
      .eq('client_id', userId).eq('is_active', true),
  ])

  if (logs.error || saved.error || used.error) {
    console.error('[meals] load failed:', logs.error?.message, saved.error?.message, used.error?.message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }

  return NextResponse.json({
    day,
    target: planTarget(plans.error ? null : (plans.data as PlanRow[] | null)),
    logs: (logs.data ?? []).map(toMealRow),
    saved: (saved.data ?? []).map(toMealRow),
    consented: !!caller.consentedAt,
    photosLeft: Math.max(0, DAILY_PHOTO_LIMIT - (used.count ?? 0)),
  })
}

/**
 * POST /api/nutrition/meals
 *
 * Two shapes:
 *   { day, savedMealId }                       tick off a saved meal
 *   { day, name, items, source?, save?, category? }   log a new meal, optionally saving it
 *     under category (breakfast, lunch, dinner or snack; the app always sends one,
 *     and one left out is worked out from the time on the person's clock)
 *
 * Totals are always recomputed here from the items, never taken from the
 * client. Saving a meal whose name matches an existing saved meal updates
 * that one instead of creating a duplicate.
 */
export async function POST(request: NextRequest) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller
  const { admin, userId } = caller

  const body = await readBody(request)
  if (!body) return NextResponse.json({ error: 'bad_request' }, { status: 400 })

  const day = parseDay(body.day)
  if (!day) return NextResponse.json({ error: 'bad_day' }, { status: 400 })
  const now = new Date().toISOString()

  // Tick off a saved meal.
  if (typeof body.savedMealId === 'string') {
    const { data: meal } = await admin.from('saved_meals').select(SAVED_COLUMNS)
      .eq('id', body.savedMealId).eq('client_id', userId).maybeSingle()
    if (!meal) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    const { data: log, error } = await admin.from('meal_logs').insert({
      client_id: userId,
      logged_on: day,
      name: meal.name,
      calories: meal.calories,
      protein: meal.protein,
      carbs: meal.carbs,
      fats: meal.fats,
      items: meal.items,
      source: 'saved',
      saved_meal_id: meal.id,
    }).select(LOG_COLUMNS).single()
    if (error || !log) {
      console.error('[meals] tick insert failed:', error?.message)
      return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    }

    const { data: updated } = await admin.from('saved_meals')
      .update({ times_logged: (meal.times_logged ?? 0) + 1, last_logged_at: now })
      .eq('id', meal.id).eq('client_id', userId)
      .select(SAVED_COLUMNS).single()

    return NextResponse.json({ log: toMealRow(log), saved: updated ? toMealRow(updated) : null })
  }

  // Log a new meal.
  const name = cleanMealName(body.name)
  const items = cleanItems(body.items)
  if (!name || items.length === 0) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }
  const totals = sumItems(items)
  const source = body.source === 'manual' ? 'manual' : 'ai'

  let savedRow: Record<string, unknown> | null = null
  if (body.save === true) {
    // Matched in JS rather than with ilike: PostgREST treats * in a pattern
    // as a wildcard, and a list of saved meals is small.
    const { data: mine } = await admin.from('saved_meals').select('id, name, times_logged')
      .eq('client_id', userId).limit(500)
    const existing = (mine ?? []).find((m) => m.name.toLowerCase() === name.toLowerCase()) ?? null

    const values = { name, ...totals, items, last_logged_at: now }
    // An update keeps the meal's category unless the app sent one.
    const category = cleanCategory(body.category)
    const result = existing
      ? await admin.from('saved_meals')
          .update({ ...values, ...(category ? { category } : {}), times_logged: (existing.times_logged ?? 0) + 1 })
          .eq('id', existing.id).eq('client_id', userId)
          .select(SAVED_COLUMNS).single()
      : await admin.from('saved_meals')
          .insert({ client_id: userId, ...values, category: category ?? categoryFor(new Date(), caller.timezone), times_logged: 1 })
          .select(SAVED_COLUMNS).single()

    if (result.error) {
      console.error('[meals] save meal failed:', result.error.message)
      return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    }
    savedRow = result.data
  }

  const { data: log, error } = await admin.from('meal_logs').insert({
    client_id: userId,
    logged_on: day,
    name,
    ...totals,
    items,
    source,
    saved_meal_id: (savedRow?.id as string | undefined) ?? null,
  }).select(LOG_COLUMNS).single()

  if (error || !log) {
    console.error('[meals] insert failed:', error?.message)
    return NextResponse.json({ error: 'save_failed' }, { status: 500 })
  }

  return NextResponse.json({ log: toMealRow(log), saved: savedRow ? toMealRow(savedRow) : null })
}
