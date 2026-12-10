'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'

// Session progress for the header. WorkoutClient owns the logged sets, the
// header sits above it in the server-rendered page, so the two meet here.
// The setter and the value live in separate contexts so WorkoutClient (which
// only writes) doesn't re-render when the header's value changes.

export interface WorkoutProgressState {
  // One entry per main exercise, in order: true when complete.
  complete: boolean[]
  // Index of the first exercise not yet complete, or null when all are done.
  currentIndex: number | null
}

const ProgressValueContext = createContext<WorkoutProgressState | null>(null)
const ProgressSetterContext = createContext<((p: WorkoutProgressState) => void) | null>(null)

export function WorkoutProgressProvider({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<WorkoutProgressState | null>(null)
  return (
    <ProgressSetterContext.Provider value={setProgress}>
      <ProgressValueContext.Provider value={progress}>{children}</ProgressValueContext.Provider>
    </ProgressSetterContext.Provider>
  )
}

export function useWorkoutProgress() {
  return useContext(ProgressValueContext)
}

export function useWorkoutProgressSetter() {
  return useContext(ProgressSetterContext)
}
