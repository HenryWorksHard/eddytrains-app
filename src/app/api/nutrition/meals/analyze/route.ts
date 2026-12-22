import Anthropic from '@anthropic-ai/sdk'
import { NextRequest, NextResponse } from 'next/server'
import { MAX_PHOTOS, estimateMeal, viaOpenRouter, type ImageMediaType } from '@/app/lib/meal-ai'
import { clip } from '@/app/lib/meal-items'
import { DAILY_PHOTO_LIMIT, readBody, requireMealLogCaller, sumItems } from '@/app/lib/meal-log'

// The model call is bounded at 50s in meal-ai; leave headroom for the rest.
export const maxDuration = 60

const MEDIA_TYPES: ImageMediaType[] = ['image/jpeg', 'image/png', 'image/webp']
// The app sends ~1000px JPEGs of a few hundred KB each, and shrinks them further
// if four together would be too big. Vercel caps a request body at 4.5 MB, so
// the base64 for all photos together has to stay under that.
const MAX_TOTAL_BASE64 = 4_200_000

/**
 * POST /api/nutrition/meals/analyze
 * Body: { images: [{ data: base64 (no data: prefix), mediaType }], note?, time? }
 *   0 to 4 photos of the same meal. With no photo the note is required: it is
 *   the meal's description, and the estimate is made from the words alone.
 *   { image, mediaType } (one photo) also works. time is the device's clock as
 *   HH:MM, so the estimate can suggest the meal's category (breakfast, lunch,
 *   dinner or snack) for My meals.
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

  const body = await readBody(request)
  if (!body) return NextResponse.json({ error: 'bad_request' }, { status: 400 })

  const raw: unknown[] = Array.isArray(body.images)
    ? body.images
    : body.image !== undefined
      ? [{ data: body.image, mediaType: body.mediaType }]
      : []
  const images: { data: string; mediaType: ImageMediaType }[] = []
  for (const r of raw) {
    const o = (r ?? {}) as Record<string, unknown>
    const data = typeof o.data === 'string' ? o.data : ''
    const mediaType = MEDIA_TYPES.find((m) => m === o.mediaType)
    if (!data || !mediaType || !/^[A-Za-z0-9+/=]+$/.test(data)) {
      return NextResponse.json({ error: 'bad_image' }, { status: 400 })
    }
    images.push({ data, mediaType })
  }
  const totalLength = images.reduce((n, i) => n + i.data.length, 0)
  if (images.length > MAX_PHOTOS || totalLength > MAX_TOTAL_BASE64) {
    return NextResponse.json({ error: 'bad_image' }, { status: 400 })
  }
  const note = typeof body.note === 'string' ? clip(body.note.replace(/\s+/g, ' ').trim(), 500) : ''
  const time = typeof body.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.time) ? body.time : null
  // A photo, a description, or both. A description on its own needs enough
  // to go on ("eggs" is a meal; "a" is not).
  if (images.length === 0 && note.length < 3) {
    return NextResponse.json({ error: 'need_description' }, { status: 400 })
  }

  // Rolling 24-hour cap per client. The request is recorded first and then
  // counted, this one included, so each of a burst of parallel requests sees
  // the others and they can't all slip under the cap. One that lands over the
  // cap is deleted again, so it doesn't count against the client.
  const { data: requestRow, error: insertError } = await admin
    .from('meal_ai_requests')
    .insert({ client_id: userId })
    .select('id')
    .single()
  if (insertError || !requestRow) {
    console.error('[analyze] request insert failed:', insertError?.message)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
  const discard = async () => {
    const { error } = await admin.from('meal_ai_requests').delete().eq('id', requestRow.id)
    if (error) console.error('[analyze] discard failed:', error.message)
  }

  const since = new Date(Date.now() - 86_400_000).toISOString()
  const { count, error: countError } = await admin
    .from('meal_ai_requests')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', userId)
    .gte('created_at', since)
  if (countError || count === null) {
    console.error('[analyze] limit check failed:', countError?.message)
    await discard()
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }
  if (count > DAILY_PHOTO_LIMIT) {
    await discard()
    return NextResponse.json({ error: 'limit', limit: DAILY_PHOTO_LIMIT }, { status: 429 })
  }

  const record = async (ok: boolean, usage: { input: number; output: number } | null) => {
    await admin.from('meal_ai_requests')
      .update({ ok, input_tokens: usage?.input ?? null, output_tokens: usage?.output ?? null })
      .eq('id', requestRow.id)
  }

  const started = Date.now()
  try {
    const result = await estimateMeal(images, note, time)
    console.log('[analyze]', viaOpenRouter() ? 'openrouter' : 'anthropic', result.kind, images.length ? `${images.length} photo(s)` : 'text only', `${Date.now() - started}ms`, result.usage)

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
      category: estimate.category,
      assumptions: estimate.assumptions,
      photosLeft: Math.max(0, DAILY_PHOTO_LIMIT - count),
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
