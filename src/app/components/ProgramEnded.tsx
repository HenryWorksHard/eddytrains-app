'use client'

import { useSyncExternalStore } from 'react'
import { Check } from 'lucide-react'
import { isNative } from '@/lib/native'
import type { EndedProgram } from '../lib/entitlements'

const noopSubscribe = () => () => {}

/**
 * What a buyer sees once their program is over and nothing else is live. The
 * iPhone app gets no link to buy another: Apple doesn't allow it (3.1.1). So
 * the link starts hidden and only shows once we know this is a browser.
 */
export default function ProgramEnded({ ended }: { ended: EndedProgram }) {
  const inBrowser = useSyncExternalStore(noopSubscribe, () => !isNative(), () => false)
  const day = new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${ended.end_date}T00:00:00Z`))
  return (
    <div className="rounded-[28px] bg-white/[0.075] p-6 text-center">
      <div className="w-14 h-14 rounded-full bg-yellow-400 text-black flex items-center justify-center mx-auto mb-4">
        <Check className="w-7 h-7" strokeWidth={2.6} />
      </div>
      <h3 className="text-[19px] font-semibold text-white leading-snug">{ended.name} is finished</h3>
      <p className="text-zinc-400 text-[15px] mt-1.5">
        Your access ended on {day}. Everything you logged is still in Progress.
      </p>
      {inBrowser && (
        <a
          href="https://cmpdcollective.com/#programs"
          className="mt-5 h-12 px-6 inline-flex items-center justify-center rounded-full bg-yellow-400 text-black font-semibold text-[15px] active:scale-[0.98] transition-transform"
        >
          See the programs
        </a>
      )}
    </div>
  )
}
