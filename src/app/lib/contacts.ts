import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { CMPD_ORG_ID } from './catalog'
import type { Contact } from './contacts-shared'
import { isMissingTable, type PreferenceRow } from './email-preferences'
import { EXPIRE_AFTER_DAYS, LAST_EMAIL } from './guide-leads'

// Everyone CMPD can email, put together fresh each time from the places they
// already live: client accounts, free guide sign-ups and injury enquiries. One
// person is one contact, matched by email address. There is no separate
// contacts table to fall out of date.
//
// Only CMPD's own organisation: another coach's clients on the platform are
// that coach's, not ours to email.

/** Apple's reviewers sign in with this one. It is not a person. */
const NOT_PEOPLE = new Set(['appreview@cmpdcollective.com'])

const PAGE = 1000

type Row = Record<string, unknown>

/** Every row, past the API's 1,000-row limit. Null when the table is not there yet. */
async function readAll<T extends Row>(
  admin: SupabaseClient,
  table: string,
  columns: string,
  order: string,
  only?: [string, string],
): Promise<T[] | null> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    let q = admin.from(table).select(columns)
    if (only) q = q.eq(only[0], only[1])
    const { data, error } = await q.order(order, { ascending: true }).range(from, from + PAGE - 1)
    if (isMissingTable(error)) return null
    if (error) throw new Error(`${table} read failed: ${error.message}`)
    rows.push(...((data ?? []) as unknown as T[]))
    if (!data || data.length < PAGE) return rows
  }
}

type Profile = { id: string; email: string | null; full_name: string | null; role: string; is_active: boolean | null; access_paused: boolean | null; created_at: string }
type ClientProgram = { id: string; client_id: string; source: string | null; is_active: boolean | null; end_date: string | null }
type Lead = { id: string; email: string; first_name: string; guide: string; created_at: string; emails_sent: number; stopped_at: string | null }
type Enquiry = { id: string; email: string | null; first_name: string | null; last_name: string | null; status: string; created_at: string }

const first = (name: string | null) => name?.trim().split(/\s+/)[0] || null

export async function loadContacts(): Promise<{ contacts: Contact[]; ready: boolean }> {
  const admin = getSupabaseAdmin()
  const [profiles, programs, leads, enquiries, prefs] = await Promise.all([
    readAll<Profile>(admin, 'profiles', 'id, email, full_name, role, is_active, access_paused, created_at', 'id', ['organization_id', CMPD_ORG_ID]),
    readAll<ClientProgram>(admin, 'client_programs', 'id, client_id, source, is_active, end_date', 'id'),
    readAll<Lead>(admin, 'guide_leads', 'id, email, first_name, guide, created_at, emails_sent, stopped_at', 'id'),
    // Never the injury answers: this page is for contact details only.
    readAll<Enquiry>(admin, 'intake_submissions', 'id, email, first_name, last_name, status, created_at', 'id'),
    readAll<PreferenceRow & { test_list: boolean }>(admin, 'email_preferences', 'email, tips, offers, news, changed_by, test_list', 'email'),
  ])

  const programsOf = new Map<string, ClientProgram[]>()
  for (const p of programs ?? []) programsOf.set(p.client_id, [...(programsOf.get(p.client_id) ?? []), p])

  // Coaches and admins are staff, not contacts, even if they tried a guide.
  const staff = new Set((profiles ?? []).filter((p) => p.role !== 'client').map((p) => (p.email ?? '').trim().toLowerCase()))

  const byEmail = new Map<string, Contact>()
  const get = (raw: string | null, at: string): Contact | null => {
    const email = (raw ?? '').trim().toLowerCase()
    if (!email.includes('@') || NOT_PEOPLE.has(email) || staff.has(email)) return null
    let c = byEmail.get(email)
    if (!c) {
      c = {
        email, name: null, firstName: null, userId: null, client: null, buyer: false, guides: [], inGuideEmails: false,
        enquiry: null, since: at, prefs: { tips: true, offers: true, news: true }, lockedByPerson: false, onTestList: false,
      }
      byEmail.set(email, c)
    }
    if (at < c.since) c.since = at
    return c
  }

  const today = new Date().toISOString().slice(0, 10)
  const expired = new Date(Date.now() - EXPIRE_AFTER_DAYS * 86_400_000).toISOString()
  for (const p of profiles ?? []) {
    if (p.role !== 'client') continue
    const c = get(p.email, p.created_at)
    if (!c) continue
    const theirs = programsOf.get(p.id) ?? []
    const bought = theirs.filter((x) => x.source === 'purchased')
    // Someone who only ever bought a program, and whose access has run out.
    const finished = theirs.length > 0 && bought.length === theirs.length && bought.every((x) => !!x.end_date && x.end_date < today)
    c.userId = p.id
    c.name = p.full_name?.trim() || c.name
    c.buyer = bought.length > 0
    c.client = p.is_active === false || p.access_paused || finished ? 'past' : 'current'
  }

  for (const l of leads ?? []) {
    const c = get(l.email, l.created_at)
    if (!c) continue
    c.name ??= l.first_name
    if (!c.guides.some((g) => g.guide === l.guide)) c.guides.push({ guide: l.guide, at: l.created_at })
    if (!l.stopped_at && l.emails_sent < LAST_EMAIL && l.created_at > expired) c.inGuideEmails = true
  }

  for (const e of enquiries ?? []) {
    if (e.status === 'spam') continue
    const c = get(e.email, e.created_at)
    if (!c) continue
    c.name = c.name && c.userId ? c.name : [e.first_name, e.last_name].filter(Boolean).join(' ').trim() || c.name
    if (!c.enquiry || e.created_at > c.enquiry.at) c.enquiry = { id: e.id, at: e.created_at, status: e.status }
  }

  for (const p of prefs ?? []) {
    const c = byEmail.get(p.email)
    if (!c) continue
    c.prefs = { tips: p.tips, offers: p.offers, news: p.news }
    c.lockedByPerson = p.changed_by === 'person'
    c.onTestList = p.test_list
  }

  const contacts = [...byEmail.values()].sort((a, b) => b.since.localeCompare(a.since))
  for (const c of contacts) c.firstName = first(c.name)
  return { contacts, ready: leads !== null && prefs !== null }
}
