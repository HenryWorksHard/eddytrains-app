import { NextResponse } from 'next/server'
import { TOPICS, preferencesByToken, setPreferences, stopMarketing, type PreferenceRow, type Preferences } from '@/app/lib/email-preferences'

// What someone is emailed about, opened from the links in our emails. No
// sign-in: the random token in the link is what proves it is them.
//
//   GET            what they get now, for /email-preferences
//   POST ?off=1    turn everything off. Mail apps call this straight from the
//                  List-Unsubscribe header (RFC 8058), and the page calls it
//                  when someone presses Unsubscribe in an email
//   PATCH          turn one kind on or off
//
// A GET never changes anything, because link scanners open every link.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const view = (r: PreferenceRow) => ({ email: r.email, tips: r.tips, offers: r.offers, news: r.news })

async function handle(req: Request, run: (row: PreferenceRow) => Promise<PreferenceRow>) {
  try {
    const row = await preferencesByToken(new URL(req.url).searchParams.get('t') ?? '')
    if (!row) return NextResponse.json({ error: 'Unknown link' }, { status: 404 })
    return NextResponse.json(view(await run(row)))
  } catch (e) {
    console.error('[email-preferences] failed:', e)
    return NextResponse.json({ error: 'Could not save that' }, { status: 500 })
  }
}

export const GET = (req: Request) => handle(req, async (row) => row)

export const POST = (req: Request) => handle(req, (row) => stopMarketing(row.email))

export async function PATCH(req: Request) {
  const input = await req.json().catch(() => null)
  const change: Partial<Preferences> = {}
  for (const t of TOPICS) if (typeof input?.[t] === 'boolean') change[t] = input[t]
  if (Object.keys(change).length === 0) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })
  return handle(req, (row) => setPreferences(row.email, change, 'person'))
}
