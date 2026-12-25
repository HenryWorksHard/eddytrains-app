'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Toggle } from '@/components/admin/ui'

// Where "Unsubscribe" and "choose what you get" in our emails land. The
// unsubscribe link (&off=1) turns everything off the moment the page opens, by
// posting from the browser, so a mail scanner opening the link does nothing.
// No sign-in: the token in the link is theirs alone.

type Prefs = { email: string; tips: boolean; offers: boolean; news: boolean }

const KINDS = [
  { key: 'tips', label: 'Training tips', detail: 'Advice, exercises and new free guides' },
  { key: 'offers', label: 'Offers', detail: 'New programs, discounts and coaching spots' },
  { key: 'news', label: 'App news', detail: 'What is new in the CMPD app' },
] as const

function Preferences() {
  const params = useSearchParams()
  const url = `/api/email-preferences?t=${encodeURIComponent(params.get('t') ?? '')}`
  const off = params.get('off') === '1'
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    let live = true
    fetch(off ? `${url}&off=1` : url, { method: off ? 'POST' : 'GET', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((d) => live && setPrefs(d))
      .catch(() => live && setFailed(true))
    return () => { live = false }
  }, [url, off])

  const change = async (key: (typeof KINDS)[number]['key'], on: boolean) => {
    setSaving(true)
    setError(false)
    try {
      const r = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: on }) })
      if (!r.ok) throw new Error('failed')
      setPrefs(await r.json())
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  const none = prefs && !prefs.tips && !prefs.offers && !prefs.news

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 text-zinc-100">
      <div className="max-w-md w-full">
        {failed ? (
          <>
            <h1 className="text-[26px] font-bold tracking-tight text-white px-1">That link did not work</h1>
            <p className="mt-2 text-zinc-400 leading-relaxed px-1">
              Email <a href="mailto:contact@cmpdcollective.com" className="text-yellow-400">contact@cmpdcollective.com</a> and we will change it for you.
            </p>
          </>
        ) : !prefs ? (
          <p className="text-zinc-400 px-1">{off ? 'Unsubscribing you' : 'One moment'}</p>
        ) : (
          <>
            <h1 className="text-[26px] font-bold tracking-tight text-white px-1">{none ? 'You are unsubscribed' : 'What we email you about'}</h1>
            <p className="mt-2 text-zinc-400 leading-relaxed px-1">
              {none ? `Nothing more from us to ${prefs.email}. Changed your mind? Turn on just the ones you want.` : `For ${prefs.email}. Changes save as you make them.`}
            </p>
            <div className="mt-5 rounded-3xl bg-white/[0.075] divide-y divide-white/[0.06]">
              {KINDS.map((k) => (
                <div key={k.key} className="flex items-center gap-3 px-5 py-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-white">{k.label}</p>
                    <p className="text-[13px] text-zinc-400">{k.detail}</p>
                  </div>
                  <Toggle label={k.label} on={prefs[k.key]} disabled={saving} onChange={(on) => change(k.key, on)} />
                </div>
              ))}
            </div>
            {error && <p className="mt-3 text-[15px] text-red-300 px-1">That did not save. Try again.</p>}
            <p className="mt-4 text-[13px] text-zinc-500 px-1">If you have a CMPD account, emails about it, like a new password or a new program, always come through.</p>
          </>
        )}
      </div>
    </div>
  )
}

export default function EmailPreferencesPage() {
  return (
    <Suspense fallback={null}>
      <Preferences />
    </Suspense>
  )
}
