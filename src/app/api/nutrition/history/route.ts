import { NextRequest, NextResponse } from 'next/server'
import { HISTORY_LOG_COLUMNS, parseDay, requireMealLogCaller, storedTarget, toMealRow } from '@/app/lib/meal-log'

/** One calendar month as the calendar draws it is 31 days; a little slack. */
const MAX_SPAN_DAYS = 42

/**
 * GET /api/nutrition/history?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Every meal the caller logged between two days (both included), for the
 * nutrition calendar, plus the first day they ever logged a meal so the
 * calendar knows how far back there is anything to show. Read only.
 *
 * Each meal carries `target`, the daily target it was logged against (null
 * for meals logged before targets were kept, or with no plan at the time),
 * so a past day is judged by the plan it had.
 */
export async function GET(request: NextRequest) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller
  const { admin, userId } = caller

  const from = parseDay(request.nextUrl.searchParams.get('from'))
  const to = parseDay(request.nextUrl.searchParams.get('to'))
  if (!from || !to || from > to) return NextResponse.json({ error: 'bad_day' }, { status: 400 })
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  if (span > MAX_SPAN_DAYS) return NextResponse.json({ error: 'bad_day' }, { status: 400 })

  const [logs, first] = await Promise.all([
    admin.from('meal_logs').select(HISTORY_LOG_COLUMNS)
      .eq('client_id', userId).gte('logged_on', from).lte('logged_on', to)
      .order('logged_on', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1000),
    admin.from('meal_logs').select('logged_on')
      .eq('client_id', userId)
      .order('logged_on', { ascending: true })
      .limit(1),
  ])

  if (logs.error || first.error) {
    console.error('[meals/history] load failed:', logs.error?.message, first.error?.message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }

  return NextResponse.json({
    from,
    to,
    firstDay: (first.data?.[0]?.logged_on as string | undefined) ?? null,
    logs: (logs.data ?? []).map((row) => ({ ...toMealRow(row), target: storedTarget(row) })),
  })
}
