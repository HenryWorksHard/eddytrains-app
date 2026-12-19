'use client'

import { canRequestAppReview, requestAppReview } from '@/lib/native'

// When to ask a client for an App Store rating.
//
// Apple allows only its own pop-up (App Review Guideline 5.6.1 disallows
// custom review prompts), and it already limits that to three times a year
// per person and stops once they have rated. On top of that we only ask when
// it can't get in the way:
//   - right after a finished workout, on the way home, never mid-session or
//     when the app opens,
//   - from the 3rd finished workout on this phone, so they know the app,
//   - not after a session they rated 1 or 2 stars,
//   - at most once every 120 days,
//   - and not for a year after they tapped Rate CMPD in the menu themselves.
//
// The count runs on every build and on the web, so when a build with the
// plugin ships, regulars are asked after their next finished workout.

const FINISHED_KEY = 'cmpd.review.finished'
const ASKED_KEY = 'cmpd.review.askedAt'
const RATED_KEY = 'cmpd.review.ratedAt'

const MIN_FINISHED = 3
const ASK_GAP_MS = 120 * 86_400_000
const RATED_GAP_MS = 365 * 86_400_000
// Lets "Workout saved" land and Home open before the pop-up.
const DELAY_MS = 2500

function readNumber(key: string): number {
  const n = Number(localStorage.getItem(key))
  return Number.isFinite(n) ? n : 0
}

/** They tapped Rate CMPD in the menu: leave them be for a year. */
export function noteRatedFromMenu(): void {
  try {
    localStorage.setItem(RATED_KEY, String(Date.now()))
  } catch {
    // Private mode or full storage: nothing to remember, nothing breaks.
  }
}

/**
 * Call once when a workout is saved as finished. `sessionRating` is the 1 to 5
 * stars from the finish card, if they gave any.
 */
export function afterWorkoutFinished(sessionRating?: number | null): void {
  try {
    const finished = readNumber(FINISHED_KEY) + 1
    localStorage.setItem(FINISHED_KEY, String(finished))

    if (!canRequestAppReview()) return
    if (finished < MIN_FINISHED) return
    if (sessionRating && sessionRating <= 2) return

    const now = Date.now()
    const askedAt = readNumber(ASKED_KEY)
    const ratedAt = readNumber(RATED_KEY)
    if (askedAt && now - askedAt < ASK_GAP_MS) return
    if (ratedAt && now - ratedAt < RATED_GAP_MS) return

    localStorage.setItem(ASKED_KEY, String(now))
    window.setTimeout(() => void requestAppReview(), DELAY_MS)
  } catch {
    // A rating ask is never worth an error on the finish screen.
  }
}
