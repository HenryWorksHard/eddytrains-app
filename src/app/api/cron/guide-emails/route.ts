import { NextResponse } from 'next/server'
import { runDueGuideEmails } from '@/app/lib/guide-leads'

// The daily run of the free guide emails (vercel.json crons). Vercel calls it
// with "Authorization: Bearer <CRON_SECRET>"; anything else is refused, and
// with no CRON_SECRET set it refuses everything.

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const run = await runDueGuideEmails()
    console.log('[guides] daily run:', JSON.stringify(run))
    return NextResponse.json({ ok: true, ...run })
  } catch (e) {
    console.error('[guides] daily run failed:', e)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
