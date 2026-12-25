import { NextResponse } from 'next/server'
import { requireMealLogCaller } from '@/app/lib/meal-log'

/**
 * GET /api/nutrition/access: { on: boolean } for the signed-in client.
 *
 * The tab bar asks this so it can show Nutrition as locked. It only decides
 * what the tab looks like: the page and every /api/nutrition route check
 * access themselves, with this same rule.
 */
export async function GET() {
  const caller = await requireMealLogCaller()
  if (!(caller instanceof NextResponse)) return NextResponse.json({ on: true })
  if (caller.status === 403) return NextResponse.json({ on: false })
  return caller
}
