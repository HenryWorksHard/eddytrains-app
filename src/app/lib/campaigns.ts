import { createHash } from 'node:crypto'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { loadContacts } from './contacts'
import { TEST_LIST, audienceFor, findGroup, type ContactTopic } from './contacts-shared'
import { bareAddress, emailHtml, emailText, type Block } from './email-blocks'
import { ensurePreferences, isTopic } from './email-preferences'
import { getAppUrl, getFromAddress, getReplyTo, getResend } from './email'

// Emails written on Contacts and sent to a group.
//
// The rules, all kept here on the server so the page cannot get around them:
//   1. It only goes to a group after a test of the exact same words. The test
//      list is our own addresses, so sending to it needs no test first.
//   2. The number of people must be the number Louis just agreed to.
//   3. Nobody gets the same email twice. Each person is a row, claimed before
//      their email goes, and one with no clear answer is never retried.
//   4. Opt-outs are checked when it starts and again right before each batch.

/** Resend takes 100 at a time. Fewer keeps each request well inside the time limit. */
const BATCH = 50

export type CampaignInput = {
  topic: ContactTopic
  audience: string
  subject: string
  body: string
  button_label: string | null
  button_url: string | null
}

export type Campaign = CampaignInput & {
  id: string
  status: 'draft' | 'sending' | 'sent'
  tested_hash: string | null
  created_at: string
  updated_at: string
  sent_at: string | null
}

/** Something the person at the screen can fix, with the words to show them. */
export class CampaignError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

const COLUMNS = 'id, topic, audience, subject, body, button_label, button_url, status, tested_hash, created_at, updated_at, sent_at'

export function parseCampaign(input: unknown): CampaignInput {
  const v = (input ?? {}) as Record<string, unknown>
  const text = (k: string) => (typeof v[k] === 'string' ? (v[k] as string).trim() : '')
  if (!isTopic(v.topic)) throw new CampaignError('Choose what kind of email this is.')
  const group = findGroup(text('audience'))
  if (!group || group.sendable === false) throw new CampaignError('Choose who it goes to.')
  const subject = text('subject').replace(/\s+/g, ' ')
  const body = text('body').replace(/\r\n/g, '\n')
  if (!subject) throw new CampaignError('Add a subject.')
  if (subject.length > 200) throw new CampaignError('The subject is too long. Keep it under 200 characters.')
  if (!body) throw new CampaignError('Write the message.')
  if (body.length > 20000) throw new CampaignError('The message is too long.')
  const button_label = text('button_label') || null
  const button_url = text('button_url') || null
  if (!!button_label !== !!button_url) throw new CampaignError('A button needs both its words and its link.')
  if (button_label && button_label.length > 60) throw new CampaignError('The button words are too long.')
  if (button_url) {
    let ok = false
    try {
      ok = new URL(button_url).protocol === 'https:' && !/["'<>\s]/.test(button_url) && button_url.length <= 500
    } catch { /* not a link */ }
    if (!ok) throw new CampaignError('The button link must be a full link that starts with https://')
  }
  return { topic: v.topic, audience: group.value, subject, body, button_label, button_url }
}

const fingerprint = (c: CampaignInput) =>
  createHash('sha256').update(JSON.stringify([c.topic, c.subject, c.body, c.button_label, c.button_url])).digest('hex')

/** True while the words are still the ones last sent as a test. */
export const isTested = (c: Campaign) => c.tested_hash === fingerprint(c)

/** {name} becomes their first name. With no name on file, "Hi {name}," becomes "Hi,". */
const merge = (s: string, name: string | null) => (name ? s.replace(/\{name\}/gi, () => name) : s.replace(/[ \t]*\{name\}/gi, ''))

export function renderCampaign(c: CampaignInput, to: { firstName: string | null; token: string }) {
  const blocks: Block[] = merge(c.body, to.firstName)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((text) => ({ kind: 'p', text }))
  // Above the sign-off, if the last paragraph is short enough to be one.
  if (c.button_label && c.button_url) {
    const last = blocks[blocks.length - 1]
    const signOff = blocks.length > 1 && last.kind === 'p' && last.text.length <= 40
    blocks.splice(signOff ? -1 : blocks.length, 0, { kind: 'button', label: c.button_label, href: c.button_url })
  }
  const subject = merge(c.subject, to.firstName)
  blocks.unshift({ kind: 'title', text: subject })
  const page = `${getAppUrl()}/email-preferences?t=${to.token}`
  const why = 'You are getting this because you have trained with CMPD or asked for a free guide at cmpdcollective.com.'
  return {
    subject,
    html: emailHtml(
      blocks,
      `${why}<br>
                    <a href="${page}&amp;off=1" style="color:inherit; text-decoration:underline;">Unsubscribe</a> in one click, or <a href="${page}" style="color:inherit; text-decoration:underline;">choose what you get</a>.<br>
                    CMPD Collective, contact@cmpdcollective.com`,
    ),
    text: emailText(blocks, [why, `Unsubscribe: ${page}&off=1`, `Choose what you get: ${page}`, 'CMPD Collective, contact@cmpdcollective.com']),
  }
}

function message(c: CampaignInput, id: string, to: { email: string; firstName: string | null; token: string }, replyTo: string, test = false) {
  const { subject, html, text } = renderCampaign(c, to)
  return {
    from: `CMPD <${bareAddress(getFromAddress())}>`,
    to: to.email,
    replyTo,
    subject: test ? `[Test] ${subject}` : subject,
    html,
    text,
    headers: {
      'List-Unsubscribe': `<${getAppUrl()}/api/email-preferences?t=${to.token}&off=1>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    tags: [{ name: 'template', value: test ? 'campaign_test' : `campaign_${c.topic}` }, { name: 'campaign', value: id }],
  }
}

export async function getCampaign(id: string): Promise<Campaign> {
  const { data, error } = await getSupabaseAdmin().from('email_campaigns').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(`email_campaigns read failed: ${error.message}`)
  if (!data) throw new CampaignError('That email is gone.', 404)
  return data as Campaign
}

/** Saves a draft. An email that has started going out can no longer change. */
export async function saveCampaign(input: CampaignInput, id?: string): Promise<Campaign> {
  const admin = getSupabaseAdmin()
  const q = id
    ? admin.from('email_campaigns').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'draft')
    : admin.from('email_campaigns').insert(input)
  const { data, error } = await q.select(COLUMNS).maybeSingle()
  if (error) throw new Error(`email_campaigns write failed: ${error.message}`)
  if (!data) throw new CampaignError('That email has already gone out, so it cannot be changed.', 409)
  return data as Campaign
}

export async function deleteDraft(id: string) {
  const { data, error } = await getSupabaseAdmin().from('email_campaigns').delete().eq('id', id).eq('status', 'draft').select('id').maybeSingle()
  if (error) throw new Error(`email_campaigns delete failed: ${error.message}`)
  if (!data) throw new CampaignError('Only a draft can be deleted.', 409)
}

/** Sends one copy to the signed-in admin and remembers the exact words that were tested. */
export async function sendTest(id: string, me: { email: string; firstName: string | null }) {
  const c = await getCampaign(id)
  const email = me.email.trim().toLowerCase()
  const pref = (await ensurePreferences([email])).get(email)
  if (!pref) throw new Error('no preferences row for the test address')
  const res = await getResend().emails.send(message(c, id, { email, firstName: me.firstName, token: pref.token }, await getReplyTo(), true))
  if (res.error) throw new CampaignError(`The test did not send: ${res.error.message}`, 502)
  const { error } = await getSupabaseAdmin().from('email_campaigns').update({ tested_hash: fingerprint(c) }).eq('id', id)
  if (error) throw new Error(`email_campaigns write failed: ${error.message}`)
}

/** Locks the email and its list of people. Nothing is sent yet: sendNext does that. */
export async function startCampaign(id: string, expected: number) {
  const admin = getSupabaseAdmin()
  const c = await getCampaign(id)
  if (c.status !== 'draft') return
  if (c.audience !== TEST_LIST && !isTested(c)) throw new CampaignError('Send yourself a test of this version first.', 409)

  const group = findGroup(c.audience)
  if (!group) throw new CampaignError('Choose who it goes to.')
  const { contacts } = await loadContacts()
  const { send } = audienceFor(contacts, group, c.topic)
  if (send.length === 0) throw new CampaignError('There is nobody in this group to send it to.', 409)
  if (send.length !== expected) {
    throw new CampaignError(`The list just changed: it is now ${send.length} ${send.length === 1 ? 'person' : 'people'}. Check it and press Send again.`, 409)
  }

  // The people first, then the switch to sending. If this stops half way the
  // email is still a draft, and pressing Send again fills in the rest. Two tabs
  // doing it at once write the same rows, never two for one person.
  await ensurePreferences(send.map((p) => p.email))
  const wanted = new Set(send.map((p) => p.email))
  const { data: already, error: readError } = await admin.from('email_campaign_recipients').select('email').eq('campaign_id', id).eq('status', 'queued')
  if (readError) throw new Error(`recipients read failed: ${readError.message}`)
  const stale = (already ?? []).map((r) => r.email).filter((e) => !wanted.has(e))
  if (stale.length) {
    const { error } = await admin.from('email_campaign_recipients').delete().eq('campaign_id', id).eq('status', 'queued').in('email', stale)
    if (error) throw new Error(`recipients clear failed: ${error.message}`)
  }
  for (let i = 0; i < send.length; i += 500) {
    const { error } = await admin.from('email_campaign_recipients').upsert(
      send.slice(i, i + 500).map((p) => ({ campaign_id: id, email: p.email, first_name: p.firstName })),
      { onConflict: 'campaign_id,email', ignoreDuplicates: true },
    )
    if (error) throw new Error(`recipients write failed: ${error.message}`)
  }
  // Only if the words are still the ones that were tested.
  const now = new Date().toISOString()
  const { data: started, error } = await admin
    .from('email_campaigns').update({ status: 'sending', sent_at: now, updated_at: now })
    .eq('id', id).eq('status', 'draft').eq('updated_at', c.updated_at).select('id').maybeSingle()
  if (error) throw new Error(`email_campaigns write failed: ${error.message}`)
  if (!started && (await getCampaign(id)).status === 'draft') throw new CampaignError('It was edited in another tab. Send yourself a new test first.', 409)
}

export type Progress = { queued: number; sending: number; sent: number; failed: number; skipped: number; error: string | null }

export async function progressOf(id: string): Promise<Progress> {
  const admin = getSupabaseAdmin()
  const count = async (status: string) => {
    const { count: n, error } = await admin.from('email_campaign_recipients').select('email', { count: 'exact', head: true }).eq('campaign_id', id).eq('status', status)
    if (error) throw new Error(`recipients count failed: ${error.message}`)
    return n ?? 0
  }
  const [queued, sending, sent, failed, skipped] = await Promise.all(['queued', 'sending', 'sent', 'failed', 'skipped'].map(count))
  let error: string | null = null
  if (failed > 0) {
    const { data } = await admin.from('email_campaign_recipients').select('error').eq('campaign_id', id).eq('status', 'failed').limit(1).maybeSingle()
    error = data?.error ?? null
  }
  return { queued, sending, sent, failed, skipped, error }
}

/** Sends the next batch. The page calls it until nothing is queued. */
export async function sendNext(id: string): Promise<Progress> {
  const admin = getSupabaseAdmin()
  const c = await getCampaign(id)
  if (c.status === 'draft') throw new CampaignError('This email has not been started.', 409)

  const { data: waiting, error: readError } = await admin
    .from('email_campaign_recipients').select('email').eq('campaign_id', id).eq('status', 'queued').order('email').limit(BATCH)
  if (readError) throw new Error(`recipients read failed: ${readError.message}`)

  const mark = async (emails: string[], change: Record<string, unknown>) => {
    if (emails.length === 0) return
    const { error } = await admin
      .from('email_campaign_recipients').update({ ...change, updated_at: new Date().toISOString() }).eq('campaign_id', id).in('email', emails)
    if (error) throw new Error(`recipients write failed: ${error.message}`)
  }

  if (waiting?.length) {
    // Claimed before anything is sent, so two tabs can never both send one.
    const { data: mine, error } = await admin
      .from('email_campaign_recipients')
      .update({ status: 'sending', updated_at: new Date().toISOString() })
      .eq('campaign_id', id).eq('status', 'queued').in('email', waiting.map((w) => w.email))
      .select('email, first_name')
    if (error) throw new Error(`recipients claim failed: ${error.message}`)

    const claimed = (mine ?? []).sort((a, b) => a.email.localeCompare(b.email))
    if (claimed.length) {
      let prefs: Awaited<ReturnType<typeof ensurePreferences>>
      let replyTo: string
      try {
        ;[prefs, replyTo] = await Promise.all([ensurePreferences(claimed.map((m) => m.email)), getReplyTo()])
      } catch (e) {
        // Nothing has gone out yet, so these can safely wait their turn again.
        await mark(claimed.map((m) => m.email), { status: 'queued' })
        throw e
      }
      const out = claimed.filter((m) => !prefs.get(m.email)?.[c.topic])
      const go = claimed.filter((m) => prefs.get(m.email)?.[c.topic])
      await mark(out.map((m) => m.email), { status: 'skipped' })

      if (go.length) {
        const res = await getResend().batch.send(
          go.map((m) => message(c, id, { email: m.email, firstName: m.first_name, token: prefs.get(m.email)!.token }, replyTo)),
          {
            idempotencyKey: `campaign-${id}-${createHash('sha256').update(go.map((m) => m.email).join()).digest('hex').slice(0, 32)}`,
            // One address Resend refuses must not hold up the other 49.
            batchValidation: 'permissive',
          },
        )
        if (res.error) {
          // A 4xx means Resend said no and none of the batch went: safe to try
          // again. No answer, or their own fault (5xx), means it may have
          // gone, so those stay as they are and are never sent again.
          const code = res.error.statusCode ?? 0
          if (code >= 400 && code < 500) await mark(go.map((m) => m.email), { status: 'failed', error: res.error.message.slice(0, 300) })
          else console.error('[campaigns] no clear answer from Resend for', id, res.error.message)
        } else {
          const refused = new Map((res.data?.errors ?? []).map((e) => [e.index, e.message]))
          const went = go.filter((_, i) => !refused.has(i))
          await mark(went.map((m) => m.email), { status: 'sent', error: null })
          await Promise.all([...refused].map(([i, why]) => go[i]
            ? mark([go[i].email], { status: 'failed', error: why.slice(0, 300) })
            : null))
          // Resend's ids are only for the ones that went. If the counts do not
          // match, leave them out rather than file one under the wrong person.
          const ids = res.data?.data ?? []
          if (ids.length === went.length) {
            await Promise.all(went.map((m, i) => ids[i]?.id
              ? admin.from('email_campaign_recipients').update({ resend_id: ids[i].id }).eq('campaign_id', id).eq('email', m.email)
              : null))
          }
        }
      }
    }
  }

  const progress = await progressOf(id)
  if (progress.queued === 0 && c.status === 'sending') {
    await admin.from('email_campaigns').update({ status: 'sent', updated_at: new Date().toISOString() }).eq('id', id)
  }
  return progress
}

/** Puts the ones Resend refused back in the queue. */
export async function retryFailed(id: string) {
  const { error } = await getSupabaseAdmin()
    .from('email_campaign_recipients').update({ status: 'queued', error: null }).eq('campaign_id', id).eq('status', 'failed')
  if (error) throw new Error(`recipients retry failed: ${error.message}`)
}

export async function listCampaigns(): Promise<(Campaign & { progress: Progress | null })[]> {
  const { data, error } = await getSupabaseAdmin().from('email_campaigns').select(COLUMNS).order('created_at', { ascending: false }).limit(50)
  if (error) throw Object.assign(new Error(`email_campaigns read failed: ${error.message}`), { code: error.code })
  return Promise.all(((data ?? []) as Campaign[]).map(async (c) => ({ ...c, progress: c.status === 'draft' ? null : await progressOf(c.id) })))
}
