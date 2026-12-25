'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'

// Where the Unsubscribe link in a free guide email lands. It unsubscribes the
// moment the page opens (one click, as the privacy policy promises), by
// posting to /api/guides/unsubscribe from the browser. Doing it from the page
// rather than on the GET means a mail scanner opening the link does nothing.

function Unsubscribe() {
  const token = useSearchParams().get('t') ?? ''
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working')

  useEffect(() => {
    let cancelled = false
    fetch(`/api/guides/unsubscribe?t=${encodeURIComponent(token)}`, { method: 'POST' })
      .then((r) => r.json().catch(() => null).then((d) => r.ok && d?.ok))
      .then((ok) => !cancelled && setState(ok ? 'done' : 'failed'))
      .catch(() => !cancelled && setState('failed'))
    return () => {
      cancelled = true
    }
  }, [token])

  return (
    <div className="min-h-screen flex items-center justify-center px-6 text-zinc-100">
      <div className="max-w-md w-full rounded-3xl bg-white/[0.06] ring-1 ring-inset ring-white/[0.08] p-8">
        {state === 'working' && <p className="text-zinc-400">Unsubscribing you</p>}
        {state === 'done' && (
          <>
            <h1 className="text-2xl font-bold text-white">You are unsubscribed</h1>
            <p className="mt-3 text-zinc-400 leading-relaxed">
              No more guide emails, tips or offers from CMPD. Your guide still works, and if you ever buy a program, the emails about your account still come through.
            </p>
          </>
        )}
        {state === 'failed' && (
          <>
            <h1 className="text-2xl font-bold text-white">That link did not work</h1>
            <p className="mt-3 text-zinc-400 leading-relaxed">
              Email{' '}
              <a href="mailto:contact@cmpdcollective.com" className="text-yellow-400">
                contact@cmpdcollective.com
              </a>{' '}
              and we will take you off the list by hand.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={null}>
      <Unsubscribe />
    </Suspense>
  )
}
