'use client'

import { useRouter } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { openExercise, useWorkoutProgress } from './WorkoutProgress'

interface WorkoutHeaderProps {
  totalExercises: number
  title: string
  subtitle?: string | null
  emomLabel?: string | null
}

// Yellow at 55%: the segment for the exercise in progress.
const CURRENT_SEGMENT = 'bg-yellow-400/55'

export default function WorkoutHeader({ totalExercises, title, subtitle, emomLabel }: WorkoutHeaderProps) {
  const router = useRouter()
  const progress = useWorkoutProgress()
  const hasExercises = totalExercises > 0

  // Until the saved session has loaded we don't know where the client is,
  // so show the count rather than a position that might jump.
  let label = `${totalExercises} exercise${totalExercises === 1 ? '' : 's'}`
  if (progress) {
    label = progress.currentIndex === null
      ? `All ${totalExercises} exercise${totalExercises === 1 ? '' : 's'} done`
      : `Exercise ${progress.currentIndex + 1} of ${totalExercises}`
  }

  return (
    <header className="px-5 pt-4">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Back"
          className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-400 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        {hasExercises && (
          <span className="text-[14px] font-medium text-zinc-400 tabular-nums truncate">{label}</span>
        )}
        <span className="w-[38px] shrink-0" aria-hidden="true" />
      </div>

      {hasExercises && (
        // Each segment is a tap target that jumps to its exercise. The bar
        // stays 5px; the button around it is taller so it's easy to hit.
        <div className="flex gap-[5px] mt-1.5">
          {Array.from({ length: totalExercises }, (_, i) => {
            const done = progress?.complete[i] === true
            const current = progress?.currentIndex === i
            const id = progress?.ids[i]
            return (
              <button
                key={i}
                type="button"
                disabled={!id}
                onClick={() => id && openExercise(id)}
                aria-label={`Go to exercise ${i + 1}`}
                className="flex-1 py-2.5 group"
              >
                <i
                  className={`block h-[5px] rounded-full transition-colors group-active:opacity-70 ${
                    done ? 'bg-yellow-400' : current ? CURRENT_SEGMENT : 'bg-white/10'
                  }`}
                />
              </button>
            )
          })}
        </div>
      )}

      <div className="mt-5">
        {subtitle && <p className="text-[13.5px] text-zinc-500">{subtitle}</p>}
        <h1 className="text-[17px] font-semibold text-white leading-snug mt-0.5">{title}</h1>
        {emomLabel && (
          <div className="mt-2.5">
            <span className="h-7 px-3 rounded-full bg-white/10 text-zinc-300 text-[13px] font-medium inline-flex items-center">
              {emomLabel}
            </span>
          </div>
        )}
      </div>
    </header>
  )
}
