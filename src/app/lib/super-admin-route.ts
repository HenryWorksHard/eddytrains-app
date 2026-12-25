import { NextResponse } from 'next/server'
import { forbidden, getAuthContext, unauthorized, type AuthContext } from './auth-guard'
import { CampaignError } from './campaigns'
import { isMissingTable } from './email-preferences'

/**
 * Runs a route for the super admin only, and turns what goes wrong into words
 * the page can show. Everything about contacts and group emails goes through
 * this, so the check is in one place and cannot be forgotten on a new route.
 */
export async function superAdmin(what: string, run: (ctx: AuthContext) => Promise<unknown>): Promise<Response> {
  const ctx = await getAuthContext()
  if (!ctx) return unauthorized()
  if (ctx.role !== 'super_admin') return forbidden()
  try {
    return NextResponse.json(await run(ctx))
  } catch (e) {
    if (e instanceof CampaignError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error(`[contacts] ${what} failed:`, e)
    if (isMissingTable(e as { code?: string }) || /Could not find the table|does not exist/.test(String(e))) {
      return NextResponse.json({ error: 'The contacts tables are not in the database yet.', notSetUp: true }, { status: 503 })
    }
    return NextResponse.json({ error: `Could not ${what}. Try again.` }, { status: 500 })
  }
}
