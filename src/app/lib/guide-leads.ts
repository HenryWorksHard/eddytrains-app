import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { isEmailEnabled } from './email'
import { optedOutOfFollowUps, stopMarketing } from './email-preferences'
import { sendGuideEmail, GUIDE_SLUGS, type GuideSlug } from './guide-emails'

// Free guide sign-ups and their follow-up emails. Table: guide_leads
// (supabase/migrations/20261225_guides_and_contacts.sql).
//
// Email 1 (the guide) goes out the moment someone signs up. Emails 2 to 5 go
// out from the daily cron on days 2, 4, 7 and 10, and the sequence stops early
// when they buy, turn out to be training with CMPD already, unsubscribe, or
// ask for a different guide. Someone who turned these emails off before and
// then asks for a guide gets the guide and nothing after it.

const DAY = 86_400_000
const HOUR = 3_600_000

/** Days after sign-up for emails 2, 3, 4 and 5. */
export const FOLLOW_UP_DAYS = [2, 4, 7, 10]
export const LAST_EMAIL = 5

/**
 * Follow-ups still unsent this long after sign-up (the switch on
 * /platform/emails was off, or the cron was down) are dropped rather than
 * sent late. A "day 2" email arriving on day 20 helps nobody.
 */
export const EXPIRE_AFTER_DAYS = 16

/** Resend allows a couple of requests a second; stay under it. */
const SEND_GAP_MS = 600

/**
 * Stop starting new emails after this long. The route is cut off at 60s, and
 * being cut off mid-send leaves an email marked as sent that never went. What
 * is left is still due, so the next run picks it up first.
 */
const RUN_BUDGET_MS = 40_000

const LEAD_COLUMNS = 'id, email, first_name, guide, created_at, emails_sent, next_email_at, unsubscribe_token'

export type GuideLeadRow = {
  id: string
  email: string
  first_name: string
  guide: GuideSlug
  created_at: string
  emails_sent: number
  next_email_at: string
  unsubscribe_token: string
}

type StopReason = 'bought' | 'client' | 'unsubscribed' | 'newer_guide' | 'expired'

/** `_` and `%` are wildcards in LIKE, and both are legal in an email. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * When the next email is due, once `emailsSent` have gone out. Half a day
 * early, so the daily morning run sends it on the right day whatever time of
 * day they signed up.
 */
function nextDue(createdAt: string, emailsSent: number): string {
  const days = FOLLOW_UP_DAYS[emailsSent - 1]
  if (days === undefined) return new Date().toISOString() // the last one has gone; never read again
  return new Date(new Date(createdAt).getTime() + days * DAY - 12 * HOUR).toISOString()
}

/**
 * Sends email `step` exactly once. The row is claimed first (emails_sent moves
 * from step - 1 to step only if it is still step - 1), so two runs at once can
 * never both send it. If the send fails the claim is handed back and the next
 * run tries again.
 */
async function sendStep(lead: GuideLeadRow, step: number): Promise<'sent' | 'skipped'> {
  const admin = getSupabaseAdmin()
  const { data: claimed } = await admin
    .from('guide_leads')
    .update({ emails_sent: step, next_email_at: nextDue(lead.created_at, step) })
    .eq('id', lead.id)
    .eq('emails_sent', step - 1)
    .is('stopped_at', null)
    .select('id')
    .maybeSingle()
  if (!claimed) return 'skipped'

  try {
    await sendGuideEmail(step, lead)
    return 'sent'
  } catch (e) {
    await admin
      .from('guide_leads')
      .update({ emails_sent: step - 1, next_email_at: lead.next_email_at })
      .eq('id', lead.id)
      .eq('emails_sent', step)
    throw e
  }
}

async function stop(id: string, reason: StopReason) {
  await getSupabaseAdmin()
    .from('guide_leads')
    .update({ stopped_at: new Date().toISOString(), stop_reason: reason })
    .eq('id', id)
    .is('stopped_at', null)
}

/**
 * Is this person already training with CMPD? 'bought' if they bought a
 * program after asking for the guide (the sale this was for), 'client' if
 * they have a live program from before, null if neither.
 */
async function trainingAlready(email: string, since: string): Promise<'bought' | 'client' | null> {
  const admin = getSupabaseAdmin()
  const { data: profiles } = await admin
    .from('profiles')
    .select('id')
    .ilike('email', escapeLike(email))
    .limit(5)
  if (!profiles?.length) return null

  const { data: programs } = await admin
    .from('client_programs')
    .select('source, created_at, is_active')
    .in('client_id', profiles.map((p) => p.id))
  if (!programs?.length) return null

  const sinceMs = new Date(since).getTime()
  if (programs.some((p) => p.source === 'purchased' && new Date(p.created_at).getTime() >= sinceMs)) {
    return 'bought'
  }
  if (programs.some((p) => p.is_active)) return 'client'
  return null
}

export type NewLead = { guide: GuideSlug; firstName: string; email: string; source: string | null }

/**
 * Stores a sign-up and sends the guide. Returns ok once the row is stored: a
 * failed send is retried by the cron, so the person still gets it.
 */
export async function createGuideLead(input: NewLead): Promise<{ ok: true; repeat?: boolean } | { ok: false }> {
  const admin = getSupabaseAdmin()
  const email = input.email.trim().toLowerCase()

  // The same guide to the same address inside a day: they have it already.
  // Not sending it again also means this form cannot flood someone's inbox.
  const { data: recent } = await admin
    .from('guide_leads')
    .select('id')
    .eq('email', email)
    .eq('guide', input.guide)
    .gte('created_at', new Date(Date.now() - DAY).toISOString())
    .limit(1)
  if (recent?.length) return { ok: true, repeat: true }

  // A new guide takes over from any sequence already running for this
  // address, so nobody gets two sets of emails at once.
  await admin
    .from('guide_leads')
    .update({ stopped_at: new Date().toISOString(), stop_reason: 'newer_guide' })
    .eq('email', email)
    .is('stopped_at', null)
    .lt('emails_sent', LAST_EMAIL)

  const { data: lead, error } = await admin
    .from('guide_leads')
    .insert({
      email,
      first_name: input.firstName.trim(),
      guide: input.guide,
      source: input.source,
    })
    .select(LEAD_COLUMNS)
    .single()
  if (error || !lead) {
    console.error('[guides] could not store the sign-up:', error?.message, input.guide)
    return { ok: false }
  }

  try {
    await sendStep(lead as GuideLeadRow, 1)
  } catch (e) {
    console.error('[guides] stored, but the guide email failed; the cron will retry:', e)
  }
  return { ok: true }
}

export type FollowUpRun = {
  due: number
  sent: number
  stopped: number
  failed: number
  /** Still due when the time ran out; the next run sends these first. */
  left: number
  /** The follow-ups are switched off on /platform/emails. Guide emails still send. */
  followUpsOff: boolean
}

/** The daily cron: every email that is due, oldest first. */
export async function runDueGuideEmails(limit = 80): Promise<FollowUpRun> {
  const admin = getSupabaseAdmin()
  const followUpsOn = await isEmailEnabled('guide_followups')
  const now = Date.now()

  let query = admin
    .from('guide_leads')
    .select(LEAD_COLUMNS)
    .is('stopped_at', null)
    .lt('emails_sent', LAST_EMAIL)
    .lte('next_email_at', new Date(now).toISOString())
  // With the follow-ups off, only guide emails still owed are worth reading,
  // so a backlog of paused follow-ups can never crowd them out of the batch.
  if (!followUpsOn) query = query.eq('emails_sent', 0)
  const { data, error } = await query.order('next_email_at', { ascending: true }).limit(limit)
  if (error) throw new Error(`guide_leads read failed: ${error.message}`)

  const due = (data ?? []) as GuideLeadRow[]
  const run: FollowUpRun = { due: due.length, sent: 0, stopped: 0, failed: 0, left: 0, followUpsOff: !followUpsOn }
  const optedOut = await optedOutOfFollowUps(due.filter((l) => l.emails_sent > 0).map((l) => l.email))

  for (const [i, lead] of due.entries()) {
    if (Date.now() - now > RUN_BUDGET_MS) {
      run.left = due.length - i
      console.warn(`[guides] out of time with ${run.left} emails still due`)
      break
    }
    const step = lead.emails_sent + 1

    // Also ends the retries for an address that can never be delivered to.
    if (now - new Date(lead.created_at).getTime() > EXPIRE_AFTER_DAYS * DAY) {
      await stop(lead.id, 'expired')
      run.stopped++
      continue
    }

    // Step 1 is the guide itself, retried after a failed send at sign-up.
    // It goes whatever else they have turned off: they asked for it.
    if (step > 1) {
      if (optedOut.has(lead.email)) {
        await stop(lead.id, 'unsubscribed')
        run.stopped++
        continue
      }
      const training = await trainingAlready(lead.email, lead.created_at)
      if (training) {
        await stop(lead.id, training)
        run.stopped++
        continue
      }
    }

    try {
      if ((await sendStep(lead, step)) === 'sent') {
        run.sent++
        await sleep(SEND_GAP_MS)
      }
    } catch (e) {
      run.failed++
      console.error(`[guides] email ${step} to lead ${lead.id} failed:`, e)
    }
  }
  return run
}

/**
 * One click from any guide email stops the guide emails and every other tips
 * or offers email to that address. Returns false for a token that matches
 * nothing.
 */
export async function unsubscribeGuideEmails(token: string): Promise<boolean> {
  if (!UUID.test(token)) return false
  const { data: row, error } = await getSupabaseAdmin()
    .from('guide_leads')
    .select('email')
    .eq('unsubscribe_token', token)
    .maybeSingle()
  if (error) throw new Error(`unsubscribe failed: ${error.message}`)
  if (!row) return false
  await stopMarketing(row.email)
  return true
}

export type GuideStatsRow = {
  guide: GuideSlug
  signups: number
  last30: number
  emailing: number
  unsubscribed: number
  bought: number
}

/** For /platform/guides: sign-ups and sales per guide. */
export async function guideStats(): Promise<{ rows: GuideStatsRow[]; sources: { source: string; signups: number }[] }> {
  const admin = getSupabaseAdmin()
  const { data: leads, error } = await admin
    .from('guide_leads')
    .select('email, guide, source, created_at, emails_sent, stopped_at, stop_reason')
    .order('created_at', { ascending: true })
    .limit(20000)
  if (error) throw new Error(error.message)

  // Purchases, matched to sign-ups by email. Small: one row per sale.
  const { data: sales } = await admin
    .from('client_programs')
    .select('client_id, created_at')
    .eq('source', 'purchased')
  const buyerIds = [...new Set((sales ?? []).map((s) => s.client_id))]
  const { data: buyers } = buyerIds.length
    ? await admin.from('profiles').select('id, email').in('id', buyerIds)
    : { data: [] as { id: string; email: string | null }[] }
  const emailOf = new Map((buyers ?? []).map((b) => [b.id, (b.email ?? '').toLowerCase()]))
  const salesByEmail = new Map<string, number[]>()
  for (const s of sales ?? []) {
    const e = emailOf.get(s.client_id)
    if (!e) continue
    salesByEmail.set(e, [...(salesByEmail.get(e) ?? []), new Date(s.created_at).getTime()])
  }

  const monthAgo = Date.now() - 30 * DAY
  const rows: GuideStatsRow[] = GUIDE_SLUGS.map((guide) => {
    const mine = (leads ?? []).filter((l) => l.guide === guide)
    // A person counts once per guide, however many times they signed up.
    const people = new Map<string, (typeof mine)[number]>()
    for (const l of mine) if (!people.has(l.email)) people.set(l.email, l)
    let bought = 0
    for (const [email, first] of people) {
      const t = new Date(first.created_at).getTime()
      if ((salesByEmail.get(email) ?? []).some((s) => s >= t)) bought++
    }
    return {
      guide,
      signups: people.size,
      last30: [...people.values()].filter((l) => new Date(l.created_at).getTime() >= monthAgo).length,
      emailing: mine.filter((l) => !l.stopped_at && l.emails_sent < LAST_EMAIL).length,
      unsubscribed: new Set(mine.filter((l) => l.stop_reason === 'unsubscribed').map((l) => l.email)).size,
      bought,
    }
  })

  const bySource = new Map<string, number>()
  for (const l of leads ?? []) {
    const k = l.source || 'direct'
    bySource.set(k, (bySource.get(k) ?? 0) + 1)
  }
  const sources = [...bySource.entries()]
    .map(([source, signups]) => ({ source, signups }))
    .sort((a, b) => b.signups - a.signups)

  return { rows, sources }
}
