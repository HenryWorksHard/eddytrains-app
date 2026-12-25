import { getSupabaseAdmin } from '@/lib/supabase-admin'

// What each person has agreed to be emailed about, in one place. Every
// marketing email checks this first: the free guide follow-ups, anything
// written on Contacts, and the one-off client emails in the CMPD hub.
// Password, account and program emails never look here: they always send.
//
// Table: email_preferences (supabase/migrations/20261225_guides_and_contacts.sql).

export const TOPICS = ['tips', 'offers', 'news'] as const
export type Topic = (typeof TOPICS)[number]
export const isTopic = (v: unknown): v is Topic => typeof v === 'string' && (TOPICS as readonly string[]).includes(v)

export type Preferences = Record<Topic, boolean>
export type PreferenceRow = Preferences & { email: string; token: string; changed_by: 'person' | 'admin' | null }

const COLUMNS = 'email, tips, offers, news, token, changed_by'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True when the tables from the migration are not in the database yet. */
export const isMissingTable = (e: { code?: string } | null | undefined) => e?.code === '42P01' || e?.code === 'PGRST205'

export async function preferencesByToken(token: string): Promise<PreferenceRow | null> {
  if (!UUID.test(token)) return null
  const { data, error } = await getSupabaseAdmin().from('email_preferences').select(COLUMNS).eq('token', token).maybeSingle()
  if (error) throw new Error(`email_preferences read failed: ${error.message}`)
  return (data as PreferenceRow | null) ?? null
}

/** The rows for these addresses, making any that are not there yet. */
export async function ensurePreferences(emails: string[]): Promise<Map<string, PreferenceRow>> {
  const admin = getSupabaseAdmin()
  const all = [...new Set(emails.map((e) => e.trim().toLowerCase()))]
  const found = new Map<string, PreferenceRow>()
  for (let i = 0; i < all.length; i += 100) {
    const chunk = all.slice(i, i + 100)
    const { error: made } = await admin
      .from('email_preferences')
      .upsert(chunk.map((email) => ({ email })), { onConflict: 'email', ignoreDuplicates: true })
    if (made) throw new Error(`email_preferences write failed: ${made.message}`)
    const { data, error } = await admin.from('email_preferences').select(COLUMNS).in('email', chunk)
    if (error) throw new Error(`email_preferences read failed: ${error.message}`)
    for (const row of (data ?? []) as PreferenceRow[]) found.set(row.email, row)
  }
  return found
}

/**
 * Which of these addresses have turned off tips or offers. The guide
 * follow-ups are both (they teach, and they sell the program), so a no to
 * either one means none of them.
 */
export async function optedOutOfFollowUps(emails: string[]): Promise<Set<string>> {
  const all = [...new Set(emails.map((e) => e.trim().toLowerCase()))]
  const out = new Set<string>()
  for (let i = 0; i < all.length; i += 100) {
    const { data, error } = await getSupabaseAdmin()
      .from('email_preferences')
      .select('email')
      .in('email', all.slice(i, i + 100))
      .or('tips.eq.false,offers.eq.false')
    // Not knowing is not a yes: the run stops and tries again next time.
    if (error) throw new Error(`email_preferences read failed: ${error.message}`)
    for (const row of data ?? []) out.add(row.email)
  }
  return out
}

export async function setPreferences(email: string, change: Partial<Preferences>, by: 'person' | 'admin'): Promise<PreferenceRow> {
  const address = email.trim().toLowerCase()
  await ensurePreferences([address])
  const { data, error } = await getSupabaseAdmin()
    .from('email_preferences')
    .update({ ...change, changed_by: by, updated_at: new Date().toISOString() })
    .eq('email', address)
    .select(COLUMNS)
    .single()
  if (error) throw new Error(`email_preferences write failed: ${error.message}`)
  const row = data as PreferenceRow
  // The guide follow-ups are tips and offers, so a no to either stops them.
  if (!row.tips || !row.offers) await stopGuideEmails(address)
  return row
}

/** Ends any free guide follow-ups still running for this address. */
async function stopGuideEmails(email: string) {
  const { error } = await getSupabaseAdmin()
    .from('guide_leads')
    .update({ stopped_at: new Date().toISOString(), stop_reason: 'unsubscribed' })
    .eq('email', email)
    .is('stopped_at', null)
  if (error) throw new Error(`guide_leads stop failed: ${error.message}`)
}

/** Unsubscribe: no more emails that are not about their own account. */
export const stopMarketing = (email: string): Promise<PreferenceRow> =>
  setPreferences(email, { tips: false, offers: false, news: false }, 'person')
