'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

// Session progress for the header. WorkoutClient owns the logged sets, the
// header sits above it in the server-rendered page, so the two meet here.
// The setter and the value live in separate contexts so WorkoutClient (which
// only writes) doesn't re-render when the header's value changes.

export interface WorkoutProgressState {
  // One entry per main exercise, in order: true when complete.
  complete: boolean[]
  // Index of the first exercise not yet complete, or null when all are done.
  currentIndex: number | null
  // Main exercise ids, in order, so the header's segments can jump to one.
  ids: string[]
}

// Opening an exercise from elsewhere on the screen (the header's segments, a
// finished card's Next button): the matching ExerciseCard listens for this
// event and expands, then the page scrolls it into view.
export const OPEN_EXERCISE_EVENT = 'cmpd:open-exercise'

export function openExercise(exerciseId: string) {
  window.dispatchEvent(new CustomEvent<string>(OPEN_EXERCISE_EVENT, { detail: exerciseId }))
  // Two frames: one for the card to expand, one for layout to settle.
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      document.getElementById(`exercise-${exerciseId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    ),
  )
}

const ProgressValueContext = createContext<WorkoutProgressState | null>(null)
const ProgressSetterContext = createContext<((p: WorkoutProgressState) => void) | null>(null)

// Sets the client typed into but hasn't logged. Each ExerciseCard keeps its
// own entry current; CompleteWorkoutButton reads them the moment Complete (or
// Update workout) is tapped, so a typed set is never dropped without asking.
// A plain registry rather than state: it is only read on that tap, so nothing
// needs to re-render when it changes.
export interface UnloggedDraftEntry {
  // Position of the exercise on the screen, so the first one can be named.
  order: number
  exerciseName: string
  // Typed sets in set order. canLog is false when what was typed can't be
  // logged as it is (e.g. the reps box was emptied).
  sets: { setNumber: number; canLog: boolean }[]
  // Log every typed set that can be logged, the same way the Log button does.
  logAll: () => void
  // Open the card on that set and scroll to it.
  reveal: (setNumber: number) => void
}

export interface UnloggedDraftRegistry {
  set: (exerciseId: string, entry: UnloggedDraftEntry | null) => void
  // Entries in screen order.
  list: () => UnloggedDraftEntry[]
}

function createUnloggedDraftRegistry(): UnloggedDraftRegistry {
  const entries = new Map<string, UnloggedDraftEntry>()
  return {
    set: (exerciseId, entry) => {
      if (entry && entry.sets.length > 0) entries.set(exerciseId, entry)
      else entries.delete(exerciseId)
    },
    list: () => Array.from(entries.values()).sort((a, b) => a.order - b.order),
  }
}

const UnloggedDraftsContext = createContext<UnloggedDraftRegistry | null>(null)

export function WorkoutProgressProvider({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<WorkoutProgressState | null>(null)
  const [unloggedDrafts] = useState(createUnloggedDraftRegistry)
  return (
    <ProgressSetterContext.Provider value={setProgress}>
      <ProgressValueContext.Provider value={progress}>
        <UnloggedDraftsContext.Provider value={unloggedDrafts}>{children}</UnloggedDraftsContext.Provider>
      </ProgressValueContext.Provider>
    </ProgressSetterContext.Provider>
  )
}

export function useWorkoutProgress() {
  return useContext(ProgressValueContext)
}

export function useWorkoutProgressSetter() {
  return useContext(ProgressSetterContext)
}

export function useUnloggedDrafts() {
  return useContext(UnloggedDraftsContext)
}

// How long the exercise list waits for this session's saved sets before it
// shows anyway (no signal), collapsed rather than with the current one open.
const REVEAL_BACKSTOP_MS = 2500

/**
 * Holds part of the workout screen back until this session's saved sets have
 * loaded (WorkoutClient reports progress), then fades it in. The screen then
 * arrives with the current exercise already open, instead of showing every
 * exercise closed and jumping one open half a second later. It keeps its
 * space while hidden, so nothing around it moves.
 */
export function SessionReveal({ children }: { children: ReactNode }) {
  const progress = useContext(ProgressValueContext)
  const [waitedOut, setWaitedOut] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setWaitedOut(true), REVEAL_BACKSTOP_MS)
    return () => clearTimeout(t)
  }, [])
  const shown = progress !== null || waitedOut
  return <div className={shown ? 'screen-in' : 'opacity-0'}>{children}</div>
}
