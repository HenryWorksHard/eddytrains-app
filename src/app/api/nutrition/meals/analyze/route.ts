import Anthropic from '@anthropic-ai/sdk'
import { NextRequest, NextResponse } from 'next/server'
import { estimateMeal, type ImageMediaType } from '@/app/lib/meal-ai'
import { DAILY_PHOTO_LIMIT, requireMealLogCaller, sumItems } from '@/app/lib/meal-log'

// The model call is bounded at 50s in meal-ai; leave headroom for the rest.
export const maxDuration = 60

const MEDIA_TYPES: ImageMediaType[] = ['image/jpeg', 'image/png', 'image/webp']
// The app sends a ~1000px JPEG of a few hundred KB. 6 MB of base64 is ~4.5 MB
// of image, well past anything the app produces, and under Vercel's body cap.
const MAX_BASE64_LENGTH = 6_000_000

/**
 * POST /api/nutrition/meals/analyze
 * Body: { image: base64 (no data: prefix), mediaType, note? }
 *
 * Returns an estimate for the client to review. Nothing is logged here: the
 * client corrects the numbers and then POSTs to /api/nutrition/meals. The
 * photo and note are passed to Anthropic for this request only and are not
 * stored.
 */
export async function POST(request: NextRequest) {
  const caller = await requireMealLogCaller()
  if (caller instanceof NextResponse) return caller
  const { admin, userId } = caller

  if (!caller.consentedAt) {
    return NextResponse.json({ error: 'consent_required' }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }

  const image = typeof body.image === 'string' ? body.image : ''
  const mediaType = MEDIA_TYPES.find((m) => m === body.mediaType)
  if (!image || !mediaType || image.length > MAX_BASE64_LENGTH || !/^[A-Za-z0-9+/=]+$/.test(image)) {
    return NextResponse.json({ error: 'bad_image' }, { status: 400 })
  }
  const note = typeof body.note === 'string' ? body.note.replace(/\s+/g, ' ').trim().slice(0, 500) : ''

  // Rolling 24-hour cap per client. Counted before the call so a burst of
  // parallel requests can't all slip under it.
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const { count, error: countError } = await admin
    .from('meal_ai_requests')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', userId)
    .gte('created_at', since)
  if (countError) {
    console.error('[analyze] limit check failed:', countError.message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
  if ((count ?? 0) >= DAILY_PHOTO_LIMIT) {
    return NextResponse.json({ error: 'limit', limit: DAILY_PHOTO_LIMIT }, { status: 429 })
  }

  const { data: requestRow } = await admin
    .from('meal_ai_requests')
    .insert({ client_id: userId })
    .select('id')
    .single()

  const record = async (ok: boolean, usage: { input: number; output: number } | null) => {
    if (!requestRow) return
    await admin.from('meal_ai_requests')
      .update({ ok, input_tokens: usage?.input ?? null, output_tokens: usage?.output ?? null })
      .eq('id', requestRow.id)
  }

  const started = Date.now()
  try {
    const result = await estimateMeal({ data: image, mediaType }, note)
    console.log('[analyze]', result.kind, `${Date.now() - started}ms`, result.usage)

    if (result.kind !== 'ok') {
      await record(false, result.usage)
      return NextResponse.json({ error: result.kind }, { status: 422 })
    }

    await record(true, result.usage)
    const { estimate } = result
    if (!estimate.isFood) {
      return NextResponse.json({ error: 'not_food', message: estimate.assumptions }, { status: 422 })
    }

    return NextResponse.json({
      name: estimate.mealName,
      items: estimate.items,
      totals: sumItems(estimate.items),
      confidence: estimate.confidence,
      assumptions: estimate.assumptions,
      photosLeft: Math.max(0, DAILY_PHOTO_LIMIT - (count ?? 0) - 1),
    })
  } catch (err) {
    await record(false, null)
    if (err instanceof Anthropic.RateLimitError) {
      console.error('[analyze] Anthropic rate limit')
      return NextResponse.json({ error: 'busy' }, { status: 503 })
    }
    if (err instanceof Anthropic.APIError) {
      console.error('[analyze] Anthropic API error', err.status, err.message)
    } else {
      console.error('[analyze] failed:', err instanceof Error ? err.message : err)
    }
    return NextResponse.json({ error: 'failed' }, { status: 502 })
  }
}
