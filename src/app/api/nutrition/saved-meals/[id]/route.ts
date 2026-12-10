import { NextRequest, NextResponse } from 'next/server'
import { isUuid, requireMealLogCaller } from '@/app/lib/meal-log'

/**
 * DELETE /api/nutrition/saved-meals/[id]: remove a meal from "My meals".
 * Days it was already logged on keep their entries (saved_meal_id is set to
 * null by the foreign key).
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller
  const { id } = await params
  if (!isUuid(id)) return NextResponse.json({ error: 'bad_request' }, { status: 400 })

  const { error, count } = await caller.admin
    .from('saved_meals')
    .delete({ count: 'exact' })
    .eq('id', id)
    .eq('client_id', caller.userId)

  if (error) {
    console.error('[saved-meals] delete failed:', error.message)
    return NextResponse.json({ error: 'delete_failed' }, { status: 500 })
  }
  if (!count) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
