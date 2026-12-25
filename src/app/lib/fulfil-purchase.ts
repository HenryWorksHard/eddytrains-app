import type { SupabaseClient } from '@supabase/supabase-js'
import { grantPurchasedProgram } from './grant-program'
import { sendInviteEmail, sendPurchaseReadyEmail } from './email'
import { CMPD_ORG_ID } from './catalog'

/**
 * Turns a paid Stripe checkout into app access.
 *
 * Someone who buys a program from the website is not one of Eddy's invited
 * clients: they have paid and they have no account. So this does the whole
 * thing in one place — find them or make them, hand them the program for the
 * right window, and email them a link to set a password.
 *
 * Called from the Stripe webhook, which Stripe retries. Every step is written
 * to be safe to run twice: an existing buyer is reused rather than recreated,
 * and grantPurchasedProgram reports a repeat grant instead of duplicating it.
 */

export type FulfilResult =
  | {
      ok: true
      clientId: string
      programName: string
      created: boolean
      start_date: string
      end_date: string
      alreadyHad?: boolean
      /** They paid again for a program they already had. Someone should call them. */
      paidTwice?: boolean
      /** Their access was paused, and this purchase turned it back on. */
      unpaused?: boolean
      /** The program is on their account, but the email telling them failed. */
      emailFailed?: boolean
    }
  | { ok: false; error: string }

/** `_` and `%` are wildcards in LIKE, and both are legal in an email. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&')

function randomPassword(): string {
  // Never used by the buyer: they set their own through the invite link.
  return `${crypto.randomUUID()}aA1!`
}

/**
 * A login with this email that has no profile, taken over for the buyer.
 *
 * Some were left behind in early 2026. Creating the buyer
 * fails for them ("already registered") and so does every Stripe retry, so
 * they would pay and get nothing.
 *
 * The password is replaced, which also signs the login out everywhere: sign-up
 * is open, so whoever made it may not be the person who just paid. The buyer
 * sets their own through the link sent to that inbox.
 */
async function adoptLogin(admin: SupabaseClient, email: string, fullName: string): Promise<string | null> {
  // The admin API can't look a user up by email. This returns them, and sends
  // nothing.
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email })
  const id = data?.user?.id
  if (error || !id) return null
  const { error: resetError } = await admin.auth.admin.updateUserById(id, {
    password: randomPassword(),
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })
  return resetError ? null : id
}

export async function fulfilProgramPurchase(
  admin: SupabaseClient,
  params: {
    email: string
    fullName?: string | null
    /** Landing-page program id, e.g. 'shoulder'. Matches programs.slug. */
    slug: string
    /** YYYY-MM-DD; defaults to today inside the grant. */
    purchaseDate?: string
    /** When this checkout was opened. Tells a second purchase from a Stripe retry. */
    checkoutOpenedAt?: Date
  },
): Promise<FulfilResult> {
  const email = params.email.trim().toLowerCase()
  if (!email) return { ok: false, error: 'No email on the checkout session' }

  // Pinned to CMPD's own org: another tenant may own a catalog program with
  // the same slug, and a global lookup would then match two rows.
  const { data: program } = await admin
    .from('programs')
    .select('organization_id, name')
    .eq('slug', params.slug)
    .eq('program_kind', 'catalog')
    .eq('organization_id', CMPD_ORG_ID)
    .maybeSingle()

  if (!program?.organization_id) {
    return { ok: false, error: `No catalog program with slug "${params.slug}"` }
  }
  const organizationId = program.organization_id as string

  // ── find them, or make them ────────────────────────────────────────────
  const { data: existing } = await admin
    .from('profiles')
    .select('id, full_name, role, access_paused, is_active')
    .ilike('email', escapeLike(email))
    .maybeSingle()

  let clientId = existing?.id as string | undefined
  let created = false
  const programName = program.name as string

  if (!clientId) {
    const fullName = params.fullName?.trim() || email.split('@')[0]

    const { data: authUser, error: authError } = await admin.auth.admin.createUser({
      email,
      password: randomPassword(),
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })

    let loginId = authUser?.user?.id ?? null
    const madeLogin = !!loginId

    if (!loginId) {
      // A race with a second webhook delivery lands here. Look again before
      // giving up: the other delivery may have just created them.
      const { data: raced } = await admin
        .from('profiles').select('id').ilike('email', escapeLike(email)).maybeSingle()
      if (raced?.id) {
        clientId = raced.id
      } else {
        loginId = await adoptLogin(admin, email, fullName)
        if (!loginId) {
          return { ok: false, error: `Could not create the buyer: ${authError?.message ?? 'unknown'}` }
        }
      }
    }

    if (loginId) {
      clientId = loginId
      created = true

      const { error: profileError } = await admin.from('profiles').upsert({
        id: clientId,
        email,
        full_name: fullName,
        role: 'client',
        // Bought from the website rather than onboarded by Eddy. This is what
        // keeps the two kinds of client apart everywhere else in the app.
        client_type: 'self_serve',
        organization_id: organizationId,
        is_active: true,
        must_change_password: true,
        password_changed: false,
        status: 'pending',
        can_access_strength: true,
      })

      if (profileError) {
        // Leave no half-made account behind. A login that was already there
        // stays: it isn't ours to delete.
        if (madeLogin) await admin.auth.admin.deleteUser(loginId).catch(() => {})
        return { ok: false, error: `Could not create the profile: ${profileError.message}` }
      }
    }
  }

  // ── the program itself ─────────────────────────────────────────────────
  const grant = await grantPurchasedProgram(admin, {
    clientId: clientId!,
    slug: params.slug,
    organizationId,
    purchaseDate: params.purchaseDate,
  })

  if (!grant.ok) return { ok: false, error: grant.error }

  // The licence was already there before this checkout was even opened, so this
  // is a second payment and not Stripe sending the first one again.
  const paidTwice = !!(
    grant.alreadyHad && grant.grantedAt && params.checkoutOpenedAt &&
    new Date(grant.grantedAt) < params.checkoutOpenedAt
  )

  // A paused client who pays has to get in: the pause blocks the whole app,
  // including what they just bought.
  let unpaused = false
  if (existing?.role === 'client' && (existing.access_paused || existing.is_active === false)) {
    const { error: pauseError } = await admin
      .from('profiles')
      .update({ access_paused: false, is_active: true })
      .eq('id', clientId!)
    // Thrown back to Stripe, which tries again: they can't open what they paid for.
    if (pauseError) return { ok: false, error: `Could not lift the pause: ${pauseError.message}` }
    unpaused = true
  }

  // ── let them in ────────────────────────────────────────────────────────
  // A buyer who has never set a password needs a link. That is a brand-new
  // buyer, and also one whose account was made by an earlier delivery that
  // then failed at the grant: on Stripe's retry `created` is false, and before
  // 11 Dec 2026 that buyer paid and never got an email. Someone who already
  // uses the app gets an email saying it is ready, and signs in as usual.
  let needsInvite = created
  if (!needsInvite) {
    const { data: buyer } = await admin
      .from('profiles').select('password_changed').eq('id', clientId!).maybeSingle()
    if (buyer && buyer.password_changed === false) {
      const { count: liveTokens } = await admin
        .from('invite_tokens')
        .select('token', { count: 'exact', head: true })
        .eq('user_id', clientId!)
        .is('used_at', null)
        .gt('expires_at', new Date().toISOString())
      needsInvite = (liveTokens ?? 0) === 0
    }
  }
  const bought = { name: programName, start: grant.start_date, end: grant.end_date }
  let emailFailed = false
  try {
    if (needsInvite) {
      const { data: tokenRow, error: tokenError } = await admin
        .from('invite_tokens')
        .insert({ user_id: clientId, email, created_by: null })
        .select('token')
        .single()
      if (tokenError || !tokenRow?.token) throw new Error(tokenError?.message ?? 'No invite token')

      const sent = await sendInviteEmail({
        email,
        fullName: params.fullName ?? null,
        token: tokenRow.token,
        trainerName: null,
        orgName: null,
        bought,
      })
      if (sent.skipped) throw new Error('The invite email is switched off')
    } else if (!grant.alreadyHad) {
      await sendPurchaseReadyEmail({ email, fullName: existing?.full_name ?? params.fullName ?? null, bought })
    }
  } catch (e) {
    // They have paid and the program is on their account. A failed email is
    // recoverable from the users list with Resend invite; failing the whole
    // webhook here would make Stripe retry a purchase that already landed.
    console.error('[purchase] access granted but the email failed:', e)
    emailFailed = true
  }

  return {
    ok: true,
    clientId: clientId!,
    programName,
    created,
    start_date: grant.start_date,
    end_date: grant.end_date,
    alreadyHad: grant.alreadyHad,
    paidTwice,
    unpaused,
    emailFailed,
  }
}
