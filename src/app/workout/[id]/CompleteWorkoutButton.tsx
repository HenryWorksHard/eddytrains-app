'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { useRouter } from 'next/navigation'
import { Star, X } from 'lucide-react'
import { mutate } from 'swr'
import { createClient } from '../../lib/supabase/client'
import { hapticNotify } from '@/lib/native'
import { afterWorkoutFinished } from '@/app/lib/review-prompt'
import { useUnloggedDrafts } from './WorkoutProgress'

interface CompleteWorkoutButtonProps {
  workoutId: string
  clientProgramId?: string
  scheduledDate?: string
  isCompleted?: boolean
}

type Difficulty = 'too_easy' | 'just_right' | 'too_hard'

interface WorkoutRating {
  rating: number
  difficulty: Difficulty | null
  notes: string
}

// Where the finish is up to, once Done or Skip is tapped: saving, then a
// short "Workout saved" before going home.
type SavePhase = 'idle' | 'saving' | 'saved'
// The saving state shows for at least this long, then "Workout saved" holds
// for SAVED_HOLD_MS before going home: long enough to read, short enough not
// to feel slow.
const SAVING_MIN_MS = 700
const SAVED_HOLD_MS = 700

// Workout Rating Modal - Compact design
function WorkoutRatingModal({
  onSubmit,
  onSkip,
  phase,
  isFirstRating,
}: {
  onSubmit: (rating: WorkoutRating) => void
  onSkip: () => void
  phase: SavePhase
  isFirstRating: boolean
}) {
  const [rating, setRating] = useState(0)
  const [hoveredRating, setHoveredRating] = useState(0)
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null)
  const [notes, setNotes] = useState('')
  const [showNotes, setShowNotes] = useState(false)
  
  const difficultyOptions: { value: Difficulty; label: string }[] = [
    { value: 'too_easy', label: 'Easy' },
    { value: 'just_right', label: 'Good' },
    { value: 'too_hard', label: 'Hard' },
  ]
  
  const handleSubmit = () => {
    onSubmit({ rating, difficulty, notes })
  }
  
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center px-4">
      <div className="bg-white/[0.075] backdrop-blur-xl rounded-3xl w-full max-w-sm overflow-hidden animate-slide-up">
        {/* Header - Compact */}
        <div className="p-5 pb-4 text-center">
          <div className="w-12 h-12 bg-yellow-400 rounded-full flex items-center justify-center mx-auto mb-3">
            <svg className="w-6 h-6 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-[22px] font-bold tracking-[-0.01em] text-white">Nice work!</h2>
          <p className="text-zinc-400 text-[15px] mt-0.5">How was it?</p>
          {isFirstRating && (
            <p className="text-zinc-500 text-[13px] mt-2">
              Your coach uses this to adjust your next session.
            </p>
          )}
        </div>
        
        {/* Content - Compact. Locked while it saves. */}
        <div className={`px-5 pb-2 space-y-4 ${phase !== 'idle' ? 'pointer-events-none opacity-60 transition-opacity' : ''}`}>
          {/* Star Rating - Smaller */}
          <div className="flex justify-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                onMouseEnter={() => setHoveredRating(star)}
                onMouseLeave={() => setHoveredRating(0)}
                onClick={() => setRating(star)}
                className="p-0.5 transition-transform hover:scale-110"
              >
                <Star
                  className={`w-8 h-8 transition-colors ${
                    star <= (hoveredRating || rating)
                      ? 'fill-yellow-400 text-yellow-400'
                      : 'text-white/20'
                  }`}
                />
              </button>
            ))}
          </div>
          
          {/* Difficulty - Inline */}
          <div className="flex gap-2">
            {difficultyOptions.map((option) => (
              <button
                key={option.value}
                onClick={() => setDifficulty(option.value)}
                className={`flex-1 h-11 px-2 rounded-full text-center transition-all ${
                  difficulty === option.value
                    ? 'bg-yellow-400 text-black'
                    : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                <span className="text-[15px] font-medium">{option.label}</span>
              </button>
            ))}
          </div>
          
          {/* Notes Toggle */}
          {!showNotes ? (
            <button
              onClick={() => setShowNotes(true)}
              className="w-full text-zinc-400 text-[14px] hover:text-white transition-colors"
            >
              Add a note
            </button>
          ) : (
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any notes for your coach?"
              rows={2}
              autoFocus
              className="w-full px-4 py-3 bg-white/10 rounded-2xl text-white text-base placeholder-zinc-500 resize-none focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
            />
          )}
        </div>
        
        {/* Actions - Compact. Once tapped, the buttons give way to a small
            saving state, then "Workout saved", in the same 56 px row. */}
        <div className="p-5 pt-3">
          {phase === 'idle' ? (
            <div className="flex gap-2.5">
              <button
                onClick={onSkip}
                className="flex-1 h-14 bg-white/10 hover:bg-white/15 text-zinc-300 font-semibold text-[17px] rounded-full transition-colors"
              >
                Skip
              </button>
              <button
                onClick={handleSubmit}
                className="flex-1 h-14 bg-yellow-400 hover:bg-yellow-500 text-black font-semibold text-[17px] rounded-full transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <div className="h-14 flex items-center justify-center gap-2.5" role="status" aria-live="polite">
              {phase === 'saving' ? (
                <>
                  <span className="relative w-5 h-5" aria-hidden="true">
                    <span className="absolute inset-0 rounded-full border-2 border-white/15" />
                    <span className="absolute inset-0 rounded-full border-2 border-yellow-400 border-t-transparent animate-spin" />
                  </span>
                  <span className="text-zinc-300 text-[15px] font-medium">Saving your workout</span>
                </>
              ) : (
                <>
                  <span className="w-6 h-6 rounded-full bg-yellow-400 flex items-center justify-center animate-pop-in" aria-hidden="true">
                    <svg className="w-3.5 h-3.5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  </span>
                  <span className="text-white text-[15px] font-semibold">Workout saved</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// What the unlogged-sets sheet is asking about. Built from the registry the
// exercise cards keep (see WorkoutProgress.tsx) at the moment of the tap.
interface UnloggedPrompt {
  action: 'complete' | 'update'
  exerciseName: string
  setNumber: number
  // Other typed sets besides the one named.
  others: number
  // The named set can't be logged as typed (e.g. its reps box is empty), so
  // the sheet offers to go to it instead of logging it.
  blocked: boolean
  reveal: () => void
}

// Asked before finishing (or updating) when a set was typed but never
// logged, so typed values are never dropped without the client knowing.
function UnloggedSetsSheet({
  prompt,
  onLog,
  onSkip,
  onGoTo,
  onClose,
}: {
  prompt: UnloggedPrompt
  onLog: () => void
  onSkip: () => void
  onGoTo: () => void
  onClose: () => void
}) {
  const many = prompt.others > 0
  const it = many ? 'them' : 'it'
  const finish = prompt.action === 'complete' ? 'finish' : 'save'
  const Finish = prompt.action === 'complete' ? 'Finish' : 'Save'
  const others = prompt.others === 1 ? '1 other set' : `${prompt.others} other sets`
  const message = prompt.blocked
    ? `You typed set ${prompt.setNumber} of ${prompt.exerciseName} but it can't be logged as it is.`
    : many
    ? `You typed set ${prompt.setNumber} of ${prompt.exerciseName} and ${others} but didn't log them.`
    : `You typed set ${prompt.setNumber} of ${prompt.exerciseName} but didn't log it.`

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center px-4"
      onClick={onClose}
    >
      <div
        className="bg-white/[0.075] backdrop-blur-xl rounded-3xl w-full max-w-sm overflow-hidden animate-slide-up"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unlogged-sets-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-2">
          <div className="flex items-start justify-between gap-3">
            <h2 id="unlogged-sets-title" className="text-[17px] font-semibold text-white">
              {many ? 'Sets not logged' : 'Set not logged'}
            </h2>
            <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 -mt-2 text-zinc-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-[15px] text-zinc-400 mt-1.5 break-words">{message}</p>
        </div>
        <div className="p-5 pt-3 space-y-2.5">
          {prompt.blocked ? (
            <button
              onClick={onGoTo}
              className="w-full h-14 bg-yellow-400 hover:bg-yellow-500 text-black font-semibold text-[17px] rounded-full transition-colors"
            >
              Go to set {prompt.setNumber}
            </button>
          ) : (
            <button
              onClick={onLog}
              className="w-full h-14 bg-yellow-400 hover:bg-yellow-500 text-black font-semibold text-[17px] rounded-full transition-colors"
            >
              Log {it} and {finish}
            </button>
          )}
          <button
            onClick={onSkip}
            className="w-full h-14 bg-white/10 hover:bg-white/15 text-white font-semibold text-[17px] rounded-full transition-colors"
          >
            {Finish} without {it}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function CompleteWorkoutButton({
  workoutId,
  clientProgramId,
  scheduledDate: scheduledDateProp,
  isCompleted: initialCompleted = false
}: CompleteWorkoutButtonProps) {
  const [isCompleted, setIsCompleted] = useState(initialCompleted)
  const [optimisticComplete, setOptimisticComplete] = useState(false)
  const [optimisticError, setOptimisticError] = useState<string | null>(null)
  const [isFirstRating, setIsFirstRating] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isVisible, setIsVisible] = useState(false)
  const [showRatingModal, setShowRatingModal] = useState(false)
  // After Done or Skip on the rating card: a small "Saving your workout"
  // state, then "Workout saved", then home. The card stays up (and locked)
  // the whole time, so nobody leaves thinking it didn't save. The completion
  // itself is already in flight from the Complete tap (see startCompletion),
  // with a beacon if the app is closed, so this is feedback, not the guard.
  const [savePhase, setSavePhase] = useState<SavePhase>('idle')
  // True between the moment a fresh completion lands and the dashboard
  // navigation firing. Keeps the yellow "Completed" pill visible across
  // that window so the UI doesn't flash through the gray "Update Workout"
  // state on its way home.
  const [navigatingHome, setNavigatingHome] = useState(false)
  // Sets typed on the cards but never logged, and the sheet asking about them.
  const unloggedDrafts = useUnloggedDrafts()
  const [unloggedPrompt, setUnloggedPrompt] = useState<UnloggedPrompt | null>(null)
  const router = useRouter()
  const supabase = createClient()

  // Watch for scroll to bottom using Intersection Observer
  useEffect(() => {
    const sentinel = document.getElementById('workout-end-sentinel')
    if (!sentinel) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting)
      },
      { threshold: 0.1 }
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [])

  // The completion is sent the moment Complete is tapped — NOT after the
  // rating. Previously nothing was sent, not even the backgrounding beacon,
  // until the client picked a rating and tapped Done or Skip. Tap Complete,
  // see "How was it?", lock the phone: every set was saved but the workout
  // was never marked complete, so the week showed it as missed. (Chris,
  // 19 Sep 2026: 18 sets saved across all six exercises, no completion.)
  // The rating is optional metadata; it now follows the completion rather
  // than gating it.
  const completionRef = useRef<Promise<boolean> | null>(null)

  // scheduledDateProp is the authoritative source; fall back to local
  // "today" only when the parent didn't provide one (rare).
  const resolveScheduledDate = () => {
    if (scheduledDateProp) return scheduledDateProp
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  }

  const startCompletion = (): Promise<boolean> => {
    if (completionRef.current) return completionRef.current

    // Build the payload SYNCHRONOUSLY, before any await, so a swipe-out on
    // the very first frame still has something for the beacon to send.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const completionPayload = JSON.stringify({
      workoutId,
      clientProgramId,
      scheduledDate: resolveScheduledDate(),
      tz,
    })

    let beaconSent = false
    const sendCompletionBeacon = () => {
      if (beaconSent || typeof navigator === 'undefined' || !navigator.sendBeacon) return
      try {
        const blob = new Blob([completionPayload], { type: 'application/json' })
        if (navigator.sendBeacon('/api/workouts/complete', blob)) beaconSent = true
      } catch (e) {
        console.warn('[CompleteWorkout] beacon send failed:', e)
      }
    }
    const onHiddenBeacon = () => {
      if (document.visibilityState === 'hidden') sendCompletionBeacon()
    }
    // Registered now, while the rating modal is still on screen, so leaving
    // the app from the modal still lands the completion.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onHiddenBeacon)
      window.addEventListener('pagehide', sendCompletionBeacon)
    }

    const run = (async () => {
      try {
        // Flush pending set autosaves first so the last set's debounce
        // can't lose a race with the completion (Halley bug, 2026-06-29).
        // The flush is capped internally, so it can't block completion.
        const flushFn = (window as unknown as { __cmpdFlushWorkoutSaves?: () => Promise<void> }).__cmpdFlushWorkoutSaves
        if (flushFn) {
          try {
            await flushFn()
          } catch (e) {
            console.warn('[CompleteWorkout] flush before complete failed (continuing):', e)
          }
        }

        // keepalive lets the fetch survive the page going away; combined
        // with the beacon that's two independent routes for the write.
        const response = await fetch('/api/workouts/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: completionPayload,
        })
        if (!response.ok) throw new Error('Failed to complete workout')

        // Drop the dashboard and the adherence figure so today's completion
        // shows the moment they land there. Both are recomputed on request,
        // so invalidating is enough — there is nothing to hand them.
        mutate(
          (key) =>
            typeof key === 'string' &&
            (key.startsWith('/api/dashboard') || key.startsWith('/api/adherence')),
        )
        return true
      } catch (error) {
        console.error('Failed to complete workout:', error)
        // Last-ditch: if iOS killed the fetch, the beacon may still land it.
        sendCompletionBeacon()
        return false
      } finally {
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onHiddenBeacon)
          window.removeEventListener('pagehide', sendCompletionBeacon)
        }
      }
    })()

    completionRef.current = run
    return run
  }

  // A set typed but not logged would be lost on finishing, so ask first.
  // Returns the sheet to show, or null when there is nothing unlogged.
  const findUnlogged = (action: UnloggedPrompt['action']): UnloggedPrompt | null => {
    const typed = (unloggedDrafts?.list() ?? []).flatMap(entry =>
      entry.sets.map(s => ({ entry, setNumber: s.setNumber, canLog: s.canLog })),
    )
    if (typed.length === 0) return null
    const target = typed.find(t => !t.canLog) ?? typed[0]
    return {
      action,
      exerciseName: target.entry.exerciseName,
      setNumber: target.setNumber,
      others: typed.length - 1,
      blocked: !target.canLog,
      reveal: () => target.entry.reveal(target.setNumber),
    }
  }

  const continueAfterPrompt = (action: UnloggedPrompt['action']) => {
    if (action === 'complete') completeNow()
    else updateNow()
  }

  // "Log it and finish": log the typed sets through the cards' own Log path,
  // then carry on. flushSync commits the logs (and WorkoutClient's autosave
  // effect, which marks them unsaved) before the completion starts, so the
  // flush that runs ahead of the completion POST saves them first.
  const logUnloggedAndContinue = () => {
    const prompt = unloggedPrompt
    if (!prompt) return
    const entries = unloggedDrafts?.list() ?? []
    flushSync(() => {
      entries.forEach(entry => entry.logAll())
    })
    setUnloggedPrompt(null)
    continueAfterPrompt(prompt.action)
  }

  const continueWithoutUnlogged = () => {
    const prompt = unloggedPrompt
    setUnloggedPrompt(null)
    if (prompt) continueAfterPrompt(prompt.action)
  }

  const goToUnlogged = () => {
    const prompt = unloggedPrompt
    setUnloggedPrompt(null)
    prompt?.reveal()
  }

  const handleComplete = () => {
    if (isCompleted || isLoading) return
    const prompt = findUnlogged('complete')
    if (prompt) {
      setUnloggedPrompt(prompt)
      return
    }
    completeNow()
  }

  const completeNow = () => {
    if (isCompleted || isLoading) return
    // One-time explainer under the "How was it?" copy so clients
    // understand what the rating is used for the first time they see it.
    try {
      const key = 'cmpd:rated-workout'
      if (!localStorage.getItem(key)) {
        setIsFirstRating(true)
        localStorage.setItem(key, '1')
      }
    } catch {
      // localStorage unavailable — skip the explainer
    }
    startCompletion()
    setShowRatingModal(true)
  }

  const submitWorkoutCompletion = async (rating?: WorkoutRating) => {
    if (savePhase !== 'idle') return
    const startedAt = Date.now()
    setSavePhase('saving')
    // Flip to the yellow "Completed" pill straight away; reverted below if
    // the completion turns out to have failed.
    setOptimisticComplete(true)
    setOptimisticError(null)

    // Usually already in flight (started on tap) or finished by now.
    const ok = await (completionRef.current ?? startCompletion())

    if (!ok) {
      // Clear it so tapping Complete again starts a fresh attempt.
      completionRef.current = null
      setOptimisticComplete(false)
      setOptimisticError("Couldn't save. Tap to retry.")
      setShowRatingModal(false)
      setSavePhase('idle')
      setIsLoading(false)
      return
    }

    // The workout is complete at this point. A failed rating write must
    // never undo that, so it's best-effort.
    if (rating && (rating.rating > 0 || rating.difficulty || rating.notes)) {
      try {
        const user = await getVerifiedUser(supabase)
        if (user) {
          const scheduledDate = resolveScheduledDate()
          const { data: workoutLog } = await supabase
            .from('workout_logs')
            .select('id')
            .eq('client_id', user.id)
            .eq('workout_id', workoutId)
            .eq('scheduled_date', scheduledDate)
            .order('completed_at', { ascending: false })
            .limit(1)
            .maybeSingle()

          const ratingFields = {
            rating: rating.rating > 0 ? rating.rating : null,
            difficulty: rating.difficulty,
            notes: rating.notes || null,
          }

          if (workoutLog) {
            await supabase.from('workout_logs').update(ratingFields).eq('id', workoutLog.id)
          } else {
            await supabase.from('workout_logs').insert({
              client_id: user.id,
              workout_id: workoutId,
              completed_at: new Date().toISOString(),
              scheduled_date: scheduledDate,
              ...ratingFields,
            })
          }
        }
      } catch (e) {
        console.warn('[CompleteWorkout] rating save failed (workout still complete):', e)
      }
    }

    // The save is usually done before Done is tapped, so hold the saving
    // state long enough to read, then confirm it.
    const left = SAVING_MIN_MS - (Date.now() - startedAt)
    if (left > 0) await new Promise((r) => setTimeout(r, left))
    setSavePhase('saved')
    // Finishing the session is the one moment worth a real buzz.
    hapticNotify('success')
    // Counts the finish, and on a good one may ask iOS for its rating pop-up
    // once Home is open (rules in review-prompt.ts).
    afterWorkoutFinished(rating?.rating)
    setIsCompleted(true)
    setNavigatingHome(true)
    setIsLoading(false)

    setTimeout(() => {
      router.replace('/dashboard?completed=true')
      // The tabs are loaded ahead (BottomNav), and this workout's screen in
      // memory still says it isn't done: drop them so they reload.
      router.refresh()
    }, SAVED_HOLD_MS)
  }

  const handleRatingSubmit = (rating: WorkoutRating) => {
    submitWorkoutCompletion(rating)
  }

  const handleSkipRating = () => {
    submitWorkoutCompletion()
  }

  // "Update workout" on an already-completed day.
  const updateNow = () => {
    // Trigger a save by dispatching a custom event that WorkoutClient listens to
    window.dispatchEvent(new CustomEvent('forceSaveWorkout'))
    // Show brief feedback
    const btn = document.getElementById('update-workout-btn')
    if (btn) {
      btn.textContent = 'Saved'
      btn.classList.remove('bg-white/10', 'text-white')
      btn.classList.add('bg-yellow-400', 'text-black')
      setTimeout(() => {
        btn.textContent = 'Update workout'
        btn.classList.remove('bg-yellow-400', 'text-black')
        btn.classList.add('bg-white/10', 'text-white')
      }, 1500)
    }
  }

  const handleUpdate = () => {
    const prompt = findUnlogged('update')
    if (prompt) {
      setUnloggedPrompt(prompt)
      return
    }
    updateNow()
  }

  const unloggedSheet = unloggedPrompt && (
    <UnloggedSetsSheet
      prompt={unloggedPrompt}
      onLog={logUnloggedAndContinue}
      onSkip={continueWithoutUnlogged}
      onGoTo={goToUnlogged}
      onClose={() => setUnloggedPrompt(null)}
    />
  )

  // For already-completed workouts, show "Update Workout" button.
  // Inline (not fixed) — sits centered after the last exercise card with
  // breathing room. Page wrapper has pb-nav so BottomNav clearance is OK.
  if (isCompleted && !showRatingModal && !navigatingHome) {
    return (
      <>
        <div className="px-4 mt-6 mb-8">
          <button
            onClick={handleUpdate}
            id="update-workout-btn"
            className="w-full lg:w-fit lg:px-10 h-14 bg-white/10 text-white px-6 rounded-full font-semibold text-[17px] transition-colors flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Update workout
          </button>
        </div>
        {unloggedSheet}
      </>
    )
  }

  // The rating card. It stays up through "Saving your workout" and
  // "Workout saved" until the app goes home, so it's rendered in the
  // Completed branch below as well as the normal one. The key keeps it the
  // same card across that switch: without it, it remounts mid-save, replays
  // its slide-up and clears the stars just picked.
  const ratingModal = showRatingModal && (
    <WorkoutRatingModal
      key="rating-card"
      onSubmit={handleRatingSubmit}
      onSkip={handleSkipRating}
      phase={savePhase}
      isFirstRating={isFirstRating}
    />
  )

  // Green "Completed" pill. Shown both during the optimistic window
  // (after tapping Done, before the network resolves) AND during the brief
  // post-success delay before we navigate the user home — so the UI never
  // flickers through the gray "Update Workout" state on the way out.
  if ((optimisticComplete && !isCompleted) || navigatingHome) {
    return (
      <>
        <div className="px-4 mt-6 mb-8">
          <button
            disabled
            className="w-full lg:w-fit lg:px-10 h-14 bg-yellow-400 text-black px-6 rounded-full font-semibold text-[17px] flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
            Completed
          </button>
        </div>
        {ratingModal}
      </>
    )
  }

  return (
    <>
      <div
        className={`px-4 mt-6 mb-8 transition-all duration-300 ${
          isVisible
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        {optimisticError && (
          <div className="mb-2.5 px-4 py-2.5 bg-red-500/10 text-red-400 text-[13px] rounded-2xl text-center">
            {optimisticError}
          </div>
        )}
        <button
          onClick={handleComplete}
          disabled={isLoading}
          className="w-full lg:w-fit lg:px-10 h-14 bg-yellow-400 hover:bg-yellow-500 disabled:opacity-50 text-black px-6 rounded-full font-semibold text-[17px] transition-colors flex items-center justify-center gap-2"
        >
          {isLoading ? (
            <>
              <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Completing...
            </>
          ) : (
            <>
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Complete workout
            </>
          )}
        </button>
      </div>
      
      {/* Typed sets that were never logged: asked about before finishing */}
      {unloggedSheet}

      {ratingModal}
    </>
  )
}
