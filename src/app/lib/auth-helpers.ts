import type { SupabaseClient } from '@supabase/supabase-js'
import { clearHomeSnapshots } from '@/app/dashboard/homeData'
import { clearAccountCopies, openAs, postAccounts } from './accounts'

// Central sign-out helper. Wraps supabase.auth.signOut() with a follow-up
// POST to /api/auth/sign-out-cleanup that clears the two HttpOnly cookies
// supabase can't touch: the impersonation cookie (24h) and the profile
// cache cookie (60s). Both would otherwise survive sign-out and leak
// state to whoever signs in next on the same browser (audit fix,
// 2026-08-23).
//
// Every place that used to call supabase.auth.signOut() directly should
// call this instead. If the cleanup fails, the middleware's userId-check on
// the cache cookie (added in the same audit fix) still prevents cross-user
// leaks, but we try to clean up server-side too.
//
// It signs out this device only. Signing out used to end that person's
// sessions everywhere, which with several accounts per device would drop the
// same account out of the switcher on their phone. Changing the password
// still ends every other session (update-password).
//
// With other accounts added on this device, it opens the next one instead of
// the sign-in screen, unless `all` is set. It leaves the page itself: a full
// page load, so the in-memory SWR cache can't show this account's screens to
// whoever comes next.
export async function signOutAndClear(
  supabase: SupabaseClient,
  { all = false, loginPath = '/login' }: { all?: boolean; loginPath?: string } = {},
): Promise<void> {
  // The copies kept on the phone for fast cold starts go too.
  clearHomeSnapshots()
  clearAccountCopies()
  let leaving: string | undefined
  try {
    leaving = (await supabase.auth.getSession()).data.session?.user.id
    await supabase.auth.signOut({ scope: 'local' })
  } catch (e) {
    console.error('[signOutAndClear] supabase.auth.signOut failed:', e)
  }
  try {
    await fetch('/api/auth/sign-out-cleanup', {
      method: 'POST',
      // keepalive lets the request survive navigation.
      keepalive: true,
    })
  } catch (e) {
    console.error('[signOutAndClear] cleanup fetch failed:', e)
  }
  const res = await postAccounts(all ? { action: 'clear' } : { action: 'next', leaving }).catch(() => null)
  const to = res?.ok ? (await res.json().catch(() => null))?.to : null
  if (typeof to === 'string' && to !== '/login') openAs(to)
  else window.location.replace(loginPath)
}
