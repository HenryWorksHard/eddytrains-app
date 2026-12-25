import { NextResponse } from 'next/server'
import { unsubscribeGuideEmails } from '@/app/lib/guide-leads'

// Unsubscribe from the free guide emails.
//
// POST is the one-click unsubscribe: mail apps call it straight from the
// List-Unsubscribe header (RFC 8058), and the /guides/unsubscribe page calls
// it when someone clicks the link in an email. GET only forwards to that page,
// because link scanners open every link in an email and must not unsubscribe
// anyone by doing so.

export const runtime = 'nodejs'

function tokenFrom(req: Request): string {
  return new URL(req.url).searchParams.get('t') ?? ''
}

export async function POST(req: Request) {
  try {
    const ok = await unsubscribeGuideEmails(tokenFrom(req))
    if (!ok) return NextResponse.json({ ok: false, error: 'Unknown link' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[guides] unsubscribe failed:', e)
    return NextResponse.json({ ok: false, error: 'Could not unsubscribe' }, { status: 500 })
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  url.pathname = '/guides/unsubscribe'
  return NextResponse.redirect(url)
}
