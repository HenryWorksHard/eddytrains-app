'use client'

import useSWR from 'swr'
import { createClient } from './supabase/client'
import { clearNutritionAccess } from './nutrition-access'

export type Account = { id: string; name: string; email: string | null; role: string; picture: string | null }
export type Accounts = { current: Account; others: Account[]; full: boolean }

const URL_ = '/api/auth/accounts'
/** Other open tabs listen for this (NativeShell) and move to the new account too. */
export const ACCOUNT_CHANGED_KEY = 'cmpd:account-changed'
/** Fills in the email on the add screen when a kept account needs its password again. */
export const ADD_EMAIL_KEY = 'cmpd:add-email'
export const ADD_ACCOUNT_PATH = '/login?add=1'

export function roleLabel(role: string) {
  if (role === 'super_admin') return 'Admin'
  if (role === 'company_admin') return 'Company admin'
  if (role === 'admin' || role === 'trainer') return 'Trainer'
  return 'Client'
}

export function useAccounts() {
  return useSWR<Accounts>(
    URL_,
    async (url: string) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error('Could not load accounts')
      return res.json()
    },
    { revalidateOnFocus: false, dedupingInterval: 300000, shouldRetryOnError: false },
  ).data
}

export const postAccounts = (body: Record<string, unknown>) =>
  fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Small copies kept on the phone that belong to whoever was signed in. */
export function clearAccountCopies() {
  clearNutritionAccess()
  try {
    localStorage.removeItem('cmpd:sidebar-cache')
    localStorage.removeItem('cmpd:tz')
  } catch {
    // Nothing to clear.
  }
}

/** Open the app as the account now signed in, here and in any other tab. */
export function openAs(to: string) {
  clearAccountCopies()
  try {
    localStorage.setItem(ACCOUNT_CHANGED_KEY, `${to}|${Date.now()}`)
  } catch {
    // Other tabs catch up on their next load.
  }
  // A full page load: nothing cached in memory from the last account stays.
  window.location.replace(to)
}

/** 'gone' means that account needs its password again. Leaves the page when it works. */
export async function switchAccount(id: string): Promise<'ok' | 'gone' | 'failed'> {
  // So this page doesn't renew the old session on top of the new one.
  const auth = createClient().auth
  await auth.stopAutoRefresh()
  const res = await postAccounts({ action: 'switch', id }).catch(() => null)
  const data = res?.ok ? await res.json().catch(() => null) : null
  if (typeof data?.to === 'string') {
    openAs(data.to)
    return 'ok'
  }
  void auth.startAutoRefresh()
  return res?.status === 410 ? 'gone' : 'failed'
}
