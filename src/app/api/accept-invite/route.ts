import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { sendWelcomeAfterSignupEmail } from '@/app/lib/email'

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

// GET — validate a token without consuming it. Used by the /accept-invite page on load
// so we can show the user's email and catch expired/invalid tokens early.
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')
  if (!token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 400 })
  }

  const admin = getAdminClient()
  const { data: row, error } = await admin
    .from('invite_tokens')
    .select('token, user_id, email, expires_at, used_at')
    .eq('token', token)
    .maybeSingle()

  if (error || !row) {
    return NextResponse.json({ valid: false, reason: 'invalid' }, { status: 404 })
  }
  if (row.used_at) {
    return NextResponse.json({ valid: false, reason: 'used' }, { status: 410 })
  }
  if (new Date(row.expires_at) < new Date()) {
    // The address goes back so the page can send a new link to it. Whoever
    // holds this token got it from that inbox.
    return NextResponse.json({ valid: false, reason: 'expired', email: row.email }, { status: 410 })
  }

  return NextResponse.json({ valid: true, email: row.email })
}

// POST — consume the token and set the user's password.
export async function POST(request: NextRequest) {
  try {
    const { token, password } = await request.json()

    if (!token || !password) {
      return NextResponse.json({ error: 'Token and password are required' }, { status: 400 })
    }
    if (typeof password !== 'string' || password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
    }

    const admin = getAdminClient()

    const { data: row, error: fetchError } = await admin
      .from('invite_tokens')
      .select('token, user_id, email, expires_at, used_at, created_by')
      .eq('token', token)
      .maybeSingle()

    if (fetchError || !row) {
      return NextResponse.json({ error: 'Invalid invite link' }, { status: 404 })
    }
    if (row.used_at) {
      return NextResponse.json({ error: 'This invite link has already been used' }, { status: 410 })
    }
    if (new Date(row.expires_at) < new Date()) {
      return NextResponse.json({ error: 'This link has expired. Open it again to get a new one.' }, { status: 410 })
    }

    // Set the password, and confirm the email: the token arrived in that inbox,
    // which is the proof. Self-serve trainers are created unconfirmed, so if
    // Supabase's "Confirm email" setting is on they could otherwise never
    // sign in after setting a password.
    const { error: updateError } = await admin.auth.admin.updateUserById(row.user_id, { password, email_confirm: true })
    if (updateError) {
      console.error('[accept-invite] updateUserById error:', updateError)
      return NextResponse.json({ error: 'Failed to set password' }, { status: 500 })
    }

    // Mark token used (and null out all other active tokens for this user, since password is set)
    await admin
      .from('invite_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('user_id', row.user_id)
      .is('used_at', null)

    // Flip profile flags so middleware lets them through. The role comes back
    // so a client can be pointed at the iPhone app (trainers work on the web).
    const { data: acceptedProfile } = await admin
      .from('profiles')
      .update({
        password_changed: true,
        must_change_password: false,
        status: 'active',
      })
      .eq('id', row.user_id)
      .select('role')
      .maybeSingle()
    const role = (acceptedProfile?.role as string | undefined) ?? null

    // Fire-and-forget welcome email — don't block the response if Resend
    // hiccups. Resolve the new client's name + the inviting trainer's name
    // best-effort so we can personalise; both are optional.
    try {
      const [clientRes, trainerRes] = await Promise.all([
        admin
          .from('profiles')
          .select('full_name')
          .eq('id', row.user_id)
          .maybeSingle(),
        row.created_by
          ? admin
              .from('profiles')
              .select('full_name')
              .eq('id', row.created_by)
              .maybeSingle()
          : Promise.resolve({ data: null as { full_name: string | null } | null }),
      ])
      sendWelcomeAfterSignupEmail({
        email: row.email,
        fullName: clientRes.data?.full_name ?? null,
        trainerName: trainerRes.data?.full_name ?? null,
        forClient: role === 'client',
      }).catch((e) => {
        console.error('[accept-invite] welcome email send failed:', e)
      })
    } catch (e) {
      console.error('[accept-invite] welcome email setup failed:', e)
    }

    // Invalidate the middleware's profile cache so the new password_changed
    // value takes effect immediately rather than on the next 60s refresh.
    const response = NextResponse.json({ success: true, email: row.email, role })
    response.cookies.delete('cmpd-profile-cache')
    return response
  } catch (error) {
    console.error('[accept-invite] Error:', error)
    return NextResponse.json({ error: 'Failed to accept invite' }, { status: 500 })
  }
}
