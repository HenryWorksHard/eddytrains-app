import { Resend } from 'resend'
import { APP_STORE_URL } from './app-store'
import { emailHtml, emailText, escapeHtml, type Block } from './email-blocks'

export { escapeHtml }

// Transactional email via Resend.
// Replaces the previous Klaviyo integration (removed 2026-04-20).

/**
 * Per-template enable/disable check. Driven by the email_template_settings
 * table (managed via /platform/emails). Defaults to TRUE on any error so a
 * config glitch never silently kills all transactional email.
 */
export async function isEmailEnabled(name: string): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
    const { createClient } = await import('@supabase/supabase-js')
    const admin = createClient(url, key, { auth: { persistSession: false } })
    const { data } = await admin
      .from('email_template_settings')
      .select('enabled')
      .eq('name', name)
      .maybeSingle()
    return data?.enabled !== false
  } catch (e) {
    console.error('[email] isEmailEnabled check failed, defaulting to true:', e)
    return true
  }
}

export function getResend() {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    throw new Error('RESEND_API_KEY not set')
  }
  return new Resend(key)
}

export function getAppUrl() {
  return process.env.NEXT_PUBLIC_APP_URL || 'https://app.cmpdcollective.com'
}

export function getFromAddress() {
  return (
    process.env.RESEND_FROM_ADDRESS ||
    process.env.RESEND_FROM_INVITE ||
    'app@cmpdcollective.com'
  )
}

/**
 * Reply-to address for all transactional email. Reads from the
 * email_config table (managed via /platform/emails) so a super-admin can
 * change it without a deploy. On any DB error we fall back to the
 * RESEND_REPLY_TO env var, then to the hardcoded support inbox — that
 * way a config glitch never breaks the send pipeline.
 */
export async function getReplyTo(): Promise<string> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
    const { createClient } = await import('@supabase/supabase-js')
    const admin = createClient(url, key, { auth: { persistSession: false } })
    const { data } = await admin
      .from('email_config')
      .select('reply_to')
      .eq('id', 1)
      .maybeSingle()
    if (data?.reply_to) return data.reply_to
  } catch (e) {
    console.error('[email] getReplyTo DB read failed, falling back:', e)
  }
  return process.env.RESEND_REPLY_TO || 'cmpdcollective@gmail.com'
}

type SendInviteArgs = {
  email: string
  fullName?: string | null
  token: string
  trainerName?: string | null
  orgName?: string | null
  /** Clients get the App Store step. Trainers work on the web, so they don't. */
  forClient?: boolean
  /** Set when they bought a program on the website rather than being invited. */
  bought?: Bought
}

/** Dates are YYYY-MM-DD, straight from the grant. */
type Bought = { name: string; start: string; end: string }

const longDate = (iso: string) =>
  new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`))

const boughtDates = (b: Bought) =>
  `Week one starts ${longDate(b.start)}. You have access until ${longDate(b.end)}, the last training day.`

type Sent = { id: string | null | undefined; skipped?: boolean }

/**
 * Sends one account email in the shared CMPD look (email-blocks.ts), HTML and
 * plain text both. `footer` is plain text.
 */
async function deliver({ to, subject, blocks, footer = 'CMPD Fitness', template, replyTo }: {
  to: string
  subject: string
  blocks: Block[]
  footer?: string
  template: string
  replyTo?: string
}): Promise<Sent> {
  const result = await getResend().emails.send({
    from: getFromAddress(),
    to,
    replyTo: replyTo || (await getReplyTo()),
    subject,
    html: emailHtml(blocks, escapeHtml(footer)),
    text: emailText(blocks, [footer]),
    tags: [{ name: 'template', value: template }],
  })
  if (result.error) {
    throw new Error(`Resend error: ${result.error.message}`)
  }
  return { id: result.data?.id }
}

const hello = (fullName?: string | null): Block => ({
  kind: 'p',
  text: fullName?.trim() ? `Hi ${fullName.trim().split(' ')[0]},` : 'Hi,',
})

/**
 * "Get the iPhone app" for client emails. The button in an email opens in
 * Safari, so before 20 Dec 2026 a new client set their password on the
 * website and was never told the App Store app existed.
 */
const appStoreCard = (lead: Block[]): Block[] => [
  { kind: 'gap' },
  ...lead,
  { kind: 'button', label: 'Get the iPhone app', href: APP_STORE_URL, quiet: true },
]

/** The short version, for emails to clients who likely have the app already. */
const appStoreLine: Block = { kind: 'link', label: 'On iPhone? Get CMPD Fitness on the App Store', href: APP_STORE_URL }

export async function sendInviteEmail({
  email,
  fullName,
  token,
  trainerName,
  orgName,
  forClient = true,
  bought,
}: SendInviteArgs): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('invite'))) {
    return { id: null, skipped: true }
  }
  const link = `${getAppUrl()}/accept-invite?token=${token}`
  const by = trainerName || orgName
  return deliver({
    to: email,
    template: 'invite',
    subject: bought
      ? `${bought.name} is ready. Set your password`
      : trainerName ? `${trainerName} invited you to CMPD Fitness` : 'Your CMPD Fitness account is ready',
    blocks: [
      { kind: 'title', text: "You're in" },
      hello(fullName),
      ...(bought
        ? [
            { kind: 'p', text: `Thanks for buying ${bought.name}. Click the button below to set your password, then sign in with this email.` } as Block,
            { kind: 'p', text: boughtDates(bought) } as Block,
          ]
        : [{ kind: 'p', text: `${by ? `${by} has set up your CMPD Fitness account.` : 'Your CMPD Fitness account is ready.'} Click the button below to set your password and start training.` } as Block]),
      { kind: 'button', label: 'Set your password', href: link },
      { kind: 'copylink', href: link },
      ...(forClient
        ? appStoreCard([
            { kind: 'p', text: 'Then get the app', strong: true },
            { kind: 'p', text: 'On iPhone, download CMPD Fitness from the App Store and sign in with this email and your new password. On Android or a computer, use it in your browser at app.cmpdcollective.com.' },
          ])
        : []),
    ],
    footer: bought
      ? 'This link works for 7 days. After that, open it anyway and it will offer to send you a new one.'
      : "This link expires in 7 days. If you didn't expect this invite, you can ignore it.",
  })
}

/**
 * Sent to a client when their trainer toggles access-paused OFF.
 * Welcomes them back so they know they can re-open the app immediately.
 */
export async function sendAccessRestoredEmail({
  email,
  fullName,
  trainerName,
}: {
  email: string
  fullName?: string | null
  trainerName?: string | null
}): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('access_restored'))) {
    return { id: null, skipped: true }
  }
  return deliver({
    to: email,
    template: 'access_restored',
    subject: 'Your CMPD Fitness app access has been restored',
    blocks: [
      { kind: 'title', text: "You're back in" },
      hello(fullName),
      { kind: 'p', text: `${trainerName ? `Your trainer ${trainerName} has restored your CMPD Fitness app access.` : 'Your CMPD Fitness app access has been restored.'} You can open the app and pick up where you left off.` },
      { kind: 'button', label: 'Open CMPD Fitness', href: `${getAppUrl()}/dashboard` },
      appStoreLine,
    ],
  })
}

/**
 * Sent to a client when their trainer toggles the access-paused flag ON.
 * The client cannot use the app until access is restored. Tell them why
 * (typically unpaid invoice) and what to do about it.
 */
export async function sendAccessPausedEmail({
  email,
  fullName,
  trainerName,
}: {
  email: string
  fullName?: string | null
  trainerName?: string | null
}): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('access_paused'))) {
    return { id: null, skipped: true }
  }
  return deliver({
    to: email,
    template: 'access_paused',
    subject: 'Your CMPD Fitness app access has been paused',
    blocks: [
      { kind: 'title', text: 'Your app access has been paused' },
      hello(fullName),
      { kind: 'p', text: `${trainerName ? `Your trainer ${trainerName}` : 'Your trainer'} has paused your CMPD Fitness app access. This is usually due to an outstanding payment.` },
      { kind: 'p', text: 'To restore access, please review the most recent payment email from Stripe and complete payment. Once your trainer confirms receipt, your access will be restored automatically.' },
      { kind: 'small', text: "If you believe this is a mistake, reply to this email and we'll get it sorted." },
    ],
  })
}

/**
 * Sent to a user immediately after a successful password change.
 * Confirms the change happened and gives them a one-tap path to recover
 * if it wasn't them.
 */
export async function sendPasswordChangedEmail({
  email,
  fullName,
}: {
  email: string
  fullName?: string | null
}): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('password_changed'))) {
    return { id: null, skipped: true }
  }
  // Format timestamp in Adelaide time when Intl supports it; otherwise UTC.
  let when: string
  try {
    when = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Adelaide',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date()) + ' (Adelaide)'
  } catch {
    when = new Date().toUTCString()
  }

  return deliver({
    to: email,
    template: 'password_changed',
    subject: 'Your CMPD Fitness password was changed',
    blocks: [
      { kind: 'title', text: 'Your password was changed' },
      hello(fullName),
      { kind: 'p', text: `Your CMPD Fitness password was changed on ${when}.` },
      { kind: 'p', text: 'If this was you, no further action needed.', strong: true },
      { kind: 'alert', tone: 'red', text: "If you didn't make this change, please reset your password immediately and email contact@cmpdcollective.com" },
      { kind: 'button', label: 'Reset password', href: `${getAppUrl()}/reset-password` },
    ],
  })
}

/**
 * Sent when a user requests a password reset from /reset-password.
 * `resetLink` is a Supabase recovery link generated server-side via
 * auth.admin.generateLink — it lands on /update-password with the
 * recovery session attached.
 */
export async function sendPasswordResetEmail({
  email,
  fullName,
  resetLink,
}: {
  email: string
  fullName?: string | null
  resetLink: string
}): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('password_reset'))) {
    return { id: null, skipped: true }
  }
  return deliver({
    to: email,
    template: 'password_reset',
    subject: 'Reset your CMPD Fitness password',
    blocks: [
      { kind: 'title', text: 'Reset your password' },
      hello(fullName),
      { kind: 'p', text: 'We got a request to reset your CMPD Fitness password. Click the button below to set a new one.' },
      { kind: 'button', label: 'Set new password', href: resetLink },
      { kind: 'copylink', href: resetLink },
    ],
    footer: "This link expires in 1 hour. If you didn't request a reset, you can safely ignore this email. Your password won't change.",
  })
}

/**
 * Sent to a client when their trainer assigns them a new program.
 * Nudges them straight into the app to start their first session.
 */
export async function sendProgramAssignedEmail({
  email,
  fullName,
  programName,
  trainerName,
}: {
  email: string
  fullName?: string | null
  programName: string
  trainerName?: string | null
}): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('program_assigned'))) {
    return { id: null, skipped: true }
  }
  return deliver({
    to: email,
    template: 'program_assigned',
    subject: trainerName ? `${trainerName} just set up a new program for you` : 'A new program is ready for you',
    blocks: [
      { kind: 'title', text: 'New program ready' },
      hello(fullName),
      { kind: 'p', text: trainerName ? `${trainerName} has assigned you a new program:` : "You've been assigned a new program:" },
      { kind: 'p', text: programName, strong: true },
      { kind: 'p', text: 'Open the app to see your schedule, exercises, and start your first session.' },
      { kind: 'button', label: 'Open CMPD Fitness', href: `${getAppUrl()}/dashboard` },
      appStoreLine,
    ],
  })
}

/**
 * Someone who already uses the app bought a program on the website. A receipt
 * for something they paid for, so there is no switch to turn it off.
 */
export async function sendPurchaseReadyEmail({ email, fullName, bought }: {
  email: string
  fullName?: string | null
  bought: Bought
}): Promise<Sent> {
  return deliver({
    to: email,
    template: 'purchase_ready',
    subject: `${bought.name} is in your app`,
    blocks: [
      { kind: 'title', text: 'Your program is ready' },
      hello(fullName),
      { kind: 'p', text: `Thanks for buying ${bought.name}. It's on your CMPD Fitness account now. Sign in with this email and your usual password.` },
      { kind: 'p', text: boughtDates(bought) },
      { kind: 'button', label: 'Open CMPD Fitness', href: `${getAppUrl()}/dashboard` },
      appStoreLine,
    ],
  })
}

/** To CMPD: someone paid for a program and it needs a person to look at it. */
export async function sendPurchaseAlertEmail({ buyer, email, program, problem, sessionId }: {
  buyer: string | null
  email: string | null
  program: string
  problem: string
  sessionId: string
}): Promise<Sent> {
  return deliver({
    to: process.env.INTAKE_NOTIFY_TO || 'cmpdcollective@gmail.com',
    template: 'purchase_alert',
    replyTo: email || undefined,
    subject: `Check this sale: ${buyer || email || 'unknown buyer'}`,
    blocks: [
      { kind: 'title', text: 'Check this sale' },
      { kind: 'alert', tone: 'yellow', text: problem },
      { kind: 'fields', rows: [
        { label: 'Program', value: program },
        { label: 'Name', value: buyer || '(blank)' },
        { label: 'Email', value: email || '(none)' },
        { label: 'Stripe checkout', value: sessionId },
      ] },
    ],
    footer: 'Sent by the CMPD app. Reply to this email and it goes to the buyer.',
  })
}

/**
 * Sent to a brand-new client immediately after they complete invite
 * acceptance and set their first password. Different from the invite email
 * (which is the "you've been invited" nudge): this fires on the other side
 * of password-set to welcome them in and point them at their dashboard.
 */
export async function sendWelcomeAfterSignupEmail({
  email,
  fullName,
  trainerName,
  forClient = true,
}: {
  email: string
  fullName?: string | null
  trainerName?: string | null
  /** Clients get the App Store step. Trainers work on the web, so they don't. */
  forClient?: boolean
}): Promise<{ id: string | null | undefined; skipped?: boolean }> {
  if (!(await isEmailEnabled('welcome_after_signup'))) {
    return { id: null, skipped: true }
  }
  return deliver({
    to: email,
    template: 'welcome_after_signup',
    subject: 'Welcome to CMPD Fitness, your account is ready',
    blocks: [
      { kind: 'title', text: 'Welcome aboard' },
      hello(fullName),
      { kind: 'p', text: "Your account is set up and you're ready to start training." },
      ...(trainerName ? [{ kind: 'p', text: `${trainerName} will be checking in on your progress.` } as Block] : []),
      { kind: 'p', text: 'Open the app to see your first program and schedule.' },
      { kind: 'button', label: 'Open CMPD Fitness', href: `${getAppUrl()}/dashboard` },
      ...(forClient
        ? appStoreCard([
            { kind: 'p', text: 'On iPhone, get the CMPD Fitness app and sign in with this email and the password you just set.' },
          ])
        : []),
    ],
  })
}

/**
 * Tells Eddy an injury intake form came in from the landing page.
 *
 * This one goes to the practice, not to a client, so it does not read from
 * email_template_settings: a toggle that could silently stop enquiry alerts is
 * exactly the failure this whole path exists to prevent. The destination is
 * INTAKE_NOTIFY_TO, defaulting to the CMPD inbox.
 *
 * The answers are included in full so the email is readable on a phone without
 * opening the app, and reply-to is set to the person who filled it in so a
 * reply goes straight back to them.
 */
export async function sendIntakeNotificationEmail({
  id,
  name,
  email,
  phone,
  areas,
  redFlags,
  fields,
}: {
  id: string
  name: string
  email: string | null
  phone: string | null
  areas: string[]
  redFlags: string[]
  fields: { label: string; value: string }[]
}): Promise<{ id: string | null | undefined }> {
  return deliver({
    to: process.env.INTAKE_NOTIFY_TO || 'cmpdcollective@gmail.com',
    template: 'intake_notification',
    // Straight back to the person who filled it in.
    replyTo: email || undefined,
    subject: `New injury enquiry: ${name}${redFlags.length ? ' [screening flag]' : ''}`,
    blocks: [
      { kind: 'title', text: 'New injury enquiry' },
      { kind: 'p', text: areas.length ? `${name}: ${areas.join(', ')}` : name, strong: true },
      ...(email ? [{ kind: 'link', label: email, href: `mailto:${email}`, left: true } as Block] : []),
      ...(phone ? [{ kind: 'link', label: phone, href: `tel:${phone}`, left: true } as Block] : []),
      ...(redFlags.length
        ? [{ kind: 'alert', tone: 'yellow', text: `Screening flag. Answered yes to:\n${redFlags.join('\n')}\n\nRead this one before you book anything.` } as Block]
        : []),
      { kind: 'button', label: 'Open it in the app', href: `${getAppUrl()}/enquiries/${id}` },
      { kind: 'gap' },
      { kind: 'p', text: 'What they said', strong: true },
      { kind: 'fields', rows: fields.map((f) => ({ label: f.label, value: f.value || '(blank)' })) },
    ],
    footer: 'Sent from the injury form on cmpdcollective.com. Reply to this email and it goes to them.',
  })
}
