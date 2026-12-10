import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { getAuthContext, unauthorized } from '@/app/lib/auth-guard'

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

/**
 * Self-service account deletion. Required for App Store compliance
 * (Apple Guideline 5.1.1(v)) for any app that supports account creation.
 *
 * profiles.id references auth.users(id) with NO ACTION, so deleting the auth
 * user while the profile row exists fails ("Database error deleting user").
 * The order below is the same as the trainer-side DELETE in api/users:
 *
 *   1. Refuse an account that other accounts still hang off (a trainer with
 *      clients or an organisation owner). Their delete would fail half way;
 *      they go through support instead.
 *   2. Storage objects in profile-pictures/{uid}/* and progress-images/{uid}/*
 *   3. Trainer references on workout_logs (FK is NO ACTION; cleared).
 *   4. The client's own training history and programs. workout_logs and
 *      client_programs have no FK to profiles, so nothing cascades to them:
 *      deleted explicitly. set_logs, swaps, skips and substitutions cascade
 *      from workout_logs; client_exercise_sets from client_programs.
 *   5. The profile row, which cascades to every profile-linked table
 *      (completions, goals, 1RMs, photos, nutrition, meals, streaks...).
 *   6. The auth.users row, which revokes sign-in.
 *
 * Always returns ok on success; the client signs out + redirects to login.
 */
export async function DELETE() {
  const ctx = await getAuthContext()
  if (!ctx) return unauthorized()

  const userId = ctx.userId
  const admin = getAdminClient()

  try {
    // 1. Accounts others depend on can't be removed from here.
    const [{ count: clientCount }, { count: ownedOrgs }] = await Promise.all([
      admin.from('profiles').select('id', { count: 'exact', head: true }).eq('trainer_id', userId),
      admin.from('organizations').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
    ])
    if ((clientCount ?? 0) > 0 || (ownedOrgs ?? 0) > 0) {
      return NextResponse.json(
        { error: 'This account manages clients or an organisation. Email contact@cmpdcollective.com and we will close it for you.' },
        { status: 409 },
      )
    }

    // 2. Storage cleanup: list and remove the user's folders.
    for (const bucket of ['profile-pictures', 'progress-images'] as const) {
      try {
        const { data: files } = await admin.storage.from(bucket).list(userId, { limit: 1000 })
        if (files && files.length > 0) {
          const paths = files.map((f) => `${userId}/${f.name}`)
          await admin.storage.from(bucket).remove(paths)
        }
      } catch (e) {
        // Storage errors shouldn't block the deletion: log and continue.
        console.error(`[delete-account] storage cleanup failed for ${bucket}:`, e)
      }
    }

    // 3. Clear trainer_id references on workout_logs so the FK doesn't
    //    block deleting the profile (this FK is NO ACTION, not CASCADE).
    await admin
      .from('workout_logs')
      .update({ trainer_id: null })
      .eq('trainer_id', userId)

    // 4. The client's own history and programs (no FK, so no cascade).
    const { error: logsErr } = await admin.from('workout_logs').delete().eq('client_id', userId)
    if (logsErr) throw logsErr
    const { error: programsErr } = await admin.from('client_programs').delete().eq('client_id', userId)
    if (programsErr) throw programsErr

    // 5. The profile row; cascades to everything linked to it.
    const { error: profileErr } = await admin.from('profiles').delete().eq('id', userId)
    if (profileErr) throw profileErr

    // 6. The auth user, last.
    const { error: deleteErr } = await admin.auth.admin.deleteUser(userId)
    if (deleteErr) {
      console.error('[delete-account] deleteUser failed:', deleteErr)
      return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[delete-account] unexpected error:', e)
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 })
  }
}
