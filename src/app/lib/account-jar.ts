import type { cookies } from 'next/headers'
import { signPayload, verifyPayload } from './impersonation'

/**
 * The other accounts someone has added on this device, for the account
 * switcher in the menu.
 *
 * The account in use keeps its session where it always was (Supabase's own
 * cookies). Every other account is only its id and refresh token, in this
 * cookie, which page code can't read: while you're in a client account, no
 * script on the page can reach your admin sign-in. It is signed, so ids in it
 * can be trusted, and only sent to /api/auth.
 */
export const ACCOUNTS_COOKIE = 'cmpd-accounts'
/** Five accounts in all: the one in use and four more. */
export const MAX_KEPT = 4

export type KeptAccount = { id: string; rt: string }
type CookieStore = Awaited<ReturnType<typeof cookies>>

const OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/api/auth',
}

export async function readJar(store: CookieStore): Promise<KeptAccount[]> {
  const payload = await verifyPayload(store.get(ACCOUNTS_COOKIE)?.value)
  if (!payload) return []
  try {
    const list: unknown = JSON.parse(payload)
    if (!Array.isArray(list)) return []
    return list.filter((a): a is KeptAccount => typeof a?.id === 'string' && typeof a?.rt === 'string').slice(0, MAX_KEPT)
  } catch {
    return []
  }
}

export async function writeJar(store: CookieStore, jar: KeptAccount[]) {
  if (jar.length === 0) {
    store.set(ACCOUNTS_COOKIE, '', { ...OPTIONS, maxAge: 0 })
    return
  }
  // 400 days is the longest a browser keeps a cookie; every switch renews it.
  store.set(ACCOUNTS_COOKIE, await signPayload(JSON.stringify(jar.slice(0, MAX_KEPT))), { ...OPTIONS, maxAge: 60 * 60 * 24 * 400 })
}
