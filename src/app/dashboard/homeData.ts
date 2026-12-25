'use client'

import { apiFetch } from '@/app/lib/api'
import { createClient } from '@/app/lib/supabase/client'

/**
 * Home's three data sources, and a copy of today's Home kept on the phone.
 *
 * ONE FETCH EACH, ALL AT ONCE. Home needs the dashboard, the meal log (for
 * the calories tile) and the goals (for the goal tile). The tiles used to be
 * fetched only after the dashboard had arrived, so they loaded one after the
 * other and then popped in, pushing the page down. Now all three start
 * together and Home draws once.
 *
 * THE COPY. Opening the app cold had to wait for all three before showing
 * anything. Each successful fetch is now also kept in localStorage, so the
 * next cold start draws Home straight away from today's copy and refreshes it
 * in the background. The copy is per user (keyed by the signed-in user's id)
 * and per day (yesterday's never shows as today), and signing out clears it.
 */

export type GoalSummary = {
  id: string
  title: string
  kind: 'lift' | 'workouts' | 'body_weight' | 'custom'
  target_value: number | null
  current_value: number
  achieved: boolean
}

// Today's meal log and target, for the calories tile. Clients without
// nutrition access get a 403 here, and the tile just doesn't show.
export type MealDay = { target: { calories: number } | null; logs: { calories: number }[] }

export const dashboardKey = (day: string) => `/api/dashboard?today=${day}`
export const mealsKey = (day: string) => `/api/nutrition/meals?day=${day}`
export const GOALS_KEY = '/api/goals'

const PREFIX = 'cmpd:home:'

type Snapshot = { day: string; data: Record<string, unknown> }

async function userId(): Promise<string | null> {
  try {
    // Local only: reads the session the app already holds, no network.
    const { data } = await createClient().auth.getSession()
    return data.session?.user.id ?? null
  } catch {
    return null
  }
}

function dayOf(key: string): string | null {
  const m = key.match(/(?:today|day)=(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : null
}

/** Today's saved copy of Home for the signed-in user, or null. */
export async function readHomeSnapshot(day: string): Promise<Record<string, unknown> | null> {
  const uid = await userId()
  if (!uid) return null
  try {
    const raw = localStorage.getItem(PREFIX + uid)
    if (!raw) return null
    const snap = JSON.parse(raw) as Snapshot
    return snap.day === day ? snap.data : null
  } catch {
    return null
  }
}

/**
 * Keep a copy of a fetched value for the user who asked for it. `askedBy` is
 * read before the fetch starts; if a different account is signed in by the
 * time it lands (sign out, sign in as someone else), the value is dropped
 * rather than saved under the new account.
 */
async function remember(key: string, value: unknown, askedBy: Promise<string | null>) {
  const day = dayOf(key)
  const [uid, now] = await Promise.all([askedBy, userId()])
  if (!uid || uid !== now) return
  try {
    const raw = localStorage.getItem(PREFIX + uid)
    const prev = raw ? (JSON.parse(raw) as Snapshot) : null
    // Day-keyed entries start a fresh copy on a new day; goals have no day,
    // so they join whatever day's copy is current.
    const snapDay = day ?? prev?.day
    if (!snapDay) return
    const data = prev && prev.day === snapDay ? prev.data : {}
    data[key] = value
    localStorage.setItem(PREFIX + uid, JSON.stringify({ day: snapDay, data }))
  } catch {
    // Storage full or unavailable: the copy is a nicety, never required.
  }
}

/** Take one value out of the copy, so the next cold start doesn't show it. */
async function forget(key: string, askedBy: Promise<string | null>) {
  const uid = await askedBy
  if (!uid) return
  try {
    const raw = localStorage.getItem(PREFIX + uid)
    const snap = raw ? (JSON.parse(raw) as Snapshot) : null
    if (!snap || !(key in snap.data)) return
    delete snap.data[key]
    localStorage.setItem(PREFIX + uid, JSON.stringify(snap))
  } catch {
    // Nothing to take out.
  }
}

/** Drop every saved copy. Called on sign-out and account deletion. */
export function clearHomeSnapshots() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX)) localStorage.removeItem(k)
    }
  } catch {
    // Nothing to clear.
  }
}

export const dashboardFetcher = async (url: string) => {
  const askedBy = userId()
  const res = await fetch(url)
  if (!res.ok) throw new Error('Failed to fetch')
  const data = await res.json()
  void remember(url, data, askedBy)
  return data
}

export const goalsFetcher = async (url: string): Promise<{ goals: GoalSummary[] }> => {
  const askedBy = userId()
  const data = await fetch(url).then((r) => r.json())
  if (data && Array.isArray(data.goals)) void remember(url, data, askedBy)
  return data
}

export const mealDayFetcher = async (url: string): Promise<MealDay | null> => {
  const askedBy = userId()
  const res = await apiFetch(url)
  // Nutrition was turned off: the calories tile goes, from the copy too.
  if (res.status === 403) void forget(url, askedBy)
  if (!res.ok || res.redirected) return null
  const data = await res.json().catch(() => null)
  if (!(data && Array.isArray(data.logs))) return null
  void remember(url, data, askedBy)
  return data as MealDay
}
