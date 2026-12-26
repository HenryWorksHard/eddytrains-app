'use client'

import Link from 'next/link'
import { CalendarCheck } from 'lucide-react'
import LinkPendingLoader from '@/components/LinkPendingLoader'
import { daysBetween, longDay } from '../lib/dateUtils'
import type { StartingProgram } from '../lib/entitlements'

/**
 * What a buyer sees between paying and week one. Programs start on a Monday,
 * so without this someone who bought on a Saturday opened the app to "Rest
 * day" and nothing about when it begins. `small` is the one-line version, for
 * a day that already has a session from another program.
 */
export default function ProgramStarting({ starting, today, small }: { starting: StartingProgram; today: string; small?: boolean }) {
  const { first } = starting
  const days = daysBetween(today, starting.start_date)
  if (small) {
    return (
      <div className="mt-2 flex items-center gap-3 rounded-2xl bg-white/[0.075] px-4 py-3">
        <CalendarCheck className="w-5 h-5 text-yellow-400 shrink-0" />
        <p className="flex-1 min-w-0 text-[15px] text-white break-words">
          {starting.name} starts {longDay(starting.start_date)}
        </p>
      </div>
    )
  }
  return (
    <div className="rounded-[28px] bg-yellow-400 text-black px-[22px] pt-6 pb-[22px]">
      <p className="text-sm font-semibold opacity-70">{days === 1 ? 'Tomorrow' : `In ${days} days`}</p>
      <h2 className="text-[27px] font-extrabold tracking-tight leading-[1.15] mt-2 break-words">
        {starting.name} starts {longDay(starting.start_date)}
      </h2>
      {first && (
        <>
          <p className="text-[15px] opacity-75 mt-2.5">
            First up: {first.workoutName}, {first.exerciseCount} {first.exerciseCount === 1 ? 'exercise' : 'exercises'}
          </p>
          {/* Opened for its own day, as the calendar does, so a set logged
              early counts for that session. */}
          <Link
            href={`/workout/${first.workoutId}?clientProgramId=${first.clientProgramId}&scheduledDate=${starting.start_date}`}
            className="mt-[22px] h-14 rounded-full bg-black text-yellow-400 flex items-center justify-center gap-2.5 font-semibold text-[17px] active:scale-[0.98] transition-transform"
          >
            See the first session
            <LinkPendingLoader />
          </Link>
        </>
      )}
    </div>
  )
}
