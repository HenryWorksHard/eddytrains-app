import { NextResponse } from 'next/server'
import { createGuideLead } from '@/app/lib/guide-leads'
import { isGuideSlug } from '@/app/lib/guide-emails'
import { isEmailAddress, nameHasLink, unlinkName } from '@/app/lib/public-form'

// Receives a free guide sign-up from the landing site, stores it and emails
// the guide (see guide-leads.ts).
//
// Same arrangement as /api/intake: the landing site has no database or mail
// key, so it posts here server to server with the shared INTAKE_SECRET. Only
// a stored row gets an ok, because the landing page then tells the person the
// guide is on its way.

export const runtime = 'nodejs'

type Body = { guide?: string; first_name?: string; email?: string; source?: string | null }

/** Length-independent compare, so a wrong secret cannot be timed out character by character. */
function secretMatches(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

export async function POST(req: Request) {
  const expected = process.env.INTAKE_SECRET
  if (!expected) {
    console.error('[guides] INTAKE_SECRET is not set; refusing the sign-up')
    return NextResponse.json({ error: 'Guides are not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-intake-secret'), expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: Body
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }

  const typedName = String(body.first_name ?? '').trim()
  const firstName = unlinkName(typedName).slice(0, 60)
  const email = String(body.email ?? '').trim().toLowerCase()
  if (!isGuideSlug(body.guide) || !firstName || nameHasLink(typedName) || !isEmailAddress(email)) {
    return NextResponse.json({ error: 'Bad sign-up' }, { status: 422 })
  }
  const source = body.source ? String(body.source).trim().slice(0, 40) || null : null

  const result = await createGuideLead({ guide: body.guide, firstName, email, source })
  if (!result.ok) {
    return NextResponse.json({ error: 'Could not store the sign-up' }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}
