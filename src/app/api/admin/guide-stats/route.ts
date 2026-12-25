import { NextResponse } from 'next/server'
import { getAuthContext, unauthorized, forbidden } from '@/app/lib/auth-guard'
import { guideStats } from '@/app/lib/guide-leads'

// Sign-ups and sales per free guide, for /platform/guides. Super admin only.
export async function GET() {
  const ctx = await getAuthContext()
  if (!ctx) return unauthorized()
  if (ctx.role !== 'super_admin') return forbidden()
  try {
    return NextResponse.json(await guideStats())
  } catch (e) {
    console.error('[guides] stats failed:', e)
    return NextResponse.json({ error: 'Could not load the guide stats' }, { status: 500 })
  }
}
