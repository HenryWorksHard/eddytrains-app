import { NextRequest, NextResponse } from 'next/server'
import { isUuid, requireMealLogCaller } from '@/app/lib/meal-log'

/** DELETE /api/nutrition/meals/[id]: remove one logged meal from a day. */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller
  const { id } = await params
  if (!isUuid(id)) return NextResponse.json({ error: 'bad_request' }, { status: 400 })

  const { error, count } = await caller.admin
    .from('meal_logs')
    .delete({ count: 'exact' })
    .eq('id', id)
    .eq('client_id', caller.userId)

  if (error) {
    console.error('[meals] delete failed:', error.message)
    return NextResponse.json({ error: 'delete_failed' }, { status: 500 })
  }
  if (!count) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
