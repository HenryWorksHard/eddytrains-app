'use client'

import useSWR from 'swr'
import { useSyncExternalStore } from 'react'
import { apiFetch } from './api'

/**
 * Whether the signed-in client's coach has Nutrition turned on, for the tab
 * bar's lock. Looks only: the server checks access on every nutrition page
 * and route.
 *
 * The last answer is kept on the phone so the lock is there from the first
 * paint of a cold start, not a moment later. Signing out clears it.
 */
const KEY = '/api/nutrition/access'
const STORE = 'cmpd:nutrition-on'

async function fetchAccess(url: string): Promise<boolean> {
  const res = await apiFetch(url)
  const data = res.ok && !res.redirected ? await res.json().catch(() => null) : null
  if (typeof data?.on !== 'boolean') throw new Error('Could not check nutrition access')
  try {
    localStorage.setItem(STORE, data.on ? '1' : '0')
  } catch {
    // The copy is a nicety, never required.
  }
  return data.on
}

const noSubscribe = () => () => {}
function readSaved(): boolean | undefined {
  try {
    const v = localStorage.getItem(STORE)
    return v ? v === '1' : undefined
  } catch {
    return undefined
  }
}

export function clearNutritionAccess() {
  try {
    localStorage.removeItem(STORE)
  } catch {
    // Nothing to clear.
  }
}

/** `on` is undefined until it's known; treat that as unlocked. */
export function useNutritionAccess() {
  const saved = useSyncExternalStore(noSubscribe, readSaved, () => undefined)

  // Checked again when the app comes back to the front, so the lock clears
  // by itself after the coach turns Nutrition on.
  const { data, mutate } = useSWR(KEY, fetchAccess, {
    revalidateOnFocus: true,
    dedupingInterval: 60000,
    shouldRetryOnError: false,
  })
  return { on: data ?? saved, recheck: () => mutate().catch(() => undefined) }
}
