import { NextResponse } from 'next/server'
import { requireMealLogCaller } from '@/app/lib/meal-log'

/**
 * POST   /api/nutrition/ai-consent   the client allows meal photos to be sent to Anthropic
 * DELETE /api/nutrition/ai-consent   the client turns it off again
 *
 * App Store Guideline 5.1.2(i): explicit permission before personal data is
 * shared with a third-party AI. The analyze route refuses until this is set.
 */
async function setConsent(value: string | null) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller

  const { error } = await caller.admin
    .from('profiles')
    .update({ ai_meal_consent_at: value })
    .eq('id', caller.userId)

  if (error) {
    console.error('[ai-consent] update failed:', error.message)
    return NextResponse.json({ error: 'save_failed' }, { status: 500 })
  }
  return NextResponse.json({ consented: value !== null })
}

export async function POST() {
  return setConsent(new Date().toISOString())
}

export async function DELETE() {
  return setConsent(null)
}
