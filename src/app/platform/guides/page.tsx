'use client'

import { useEffect, useState } from 'react'
import AppLoading from '@/components/AppLoading'

// Free guide sign-ups and the sales they led to, per guide. A sale counts when
// the same email bought any program after asking for that guide.

type Row = {
  guide: string
  signups: number
  last30: number
  emailing: number
  unsubscribed: number
  bought: number
}

const NAMES: Record<string, string> = {
  knee: 'Knee',
  shoulder: 'Shoulder',
  'lower-back': 'Lower back',
  hip: 'Hip',
  neck: 'Neck',
  return: 'Return to training',
}

export default function GuidesPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [sources, setSources] = useState<{ source: string; signups: number }[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/guide-stats', { cache: 'no-store' })
      .then((r) => r.json().then((d) => (r.ok ? d : Promise.reject(new Error(d?.error ?? 'Could not load')))))
      .then((d) => {
        setRows(d.rows)
        setSources(d.sources)
      })
      .catch((e) => setError(e.message))
  }, [])

  if (error) return <p className="text-red-400">{error}</p>
  if (!rows) return <AppLoading />

  const total = rows.reduce(
    (t, r) => ({ signups: t.signups + r.signups, bought: t.bought + r.bought }),
    { signups: 0, bought: 0 },
  )
  const rate = (bought: number, signups: number) =>
    signups ? `${Math.round((bought / signups) * 100)}%` : '-'

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold text-white">Free guides</h1>
      <p className="mt-2 text-zinc-400">
        {total.signups} sign-ups, {total.bought} bought a program after ({rate(total.bought, total.signups)}).
        The guides live at cmpdcollective.com/guides.
      </p>

      <div className="mt-6 overflow-x-auto rounded-2xl bg-zinc-900 ring-1 ring-inset ring-white/[0.06]">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="px-4 py-3 font-medium">Guide</th>
              <th className="px-4 py-3 font-medium text-right">Sign-ups</th>
              <th className="px-4 py-3 font-medium text-right">Last 30 days</th>
              <th className="px-4 py-3 font-medium text-right">Getting emails</th>
              <th className="px-4 py-3 font-medium text-right">Unsubscribed</th>
              <th className="px-4 py-3 font-medium text-right">Bought</th>
              <th className="px-4 py-3 font-medium text-right">Rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.guide} className="border-t border-white/[0.06] text-zinc-200">
                <td className="px-4 py-3">{NAMES[r.guide] ?? r.guide}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.signups}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.last30}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.emailing}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.unsubscribed}</td>
                <td className="px-4 py-3 text-right tabular-nums text-yellow-400">{r.bought}</td>
                <td className="px-4 py-3 text-right tabular-nums">{rate(r.bought, r.signups)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sources.length > 0 && (
        <>
          <h2 className="mt-8 text-lg font-semibold text-white">Where sign-ups came from</h2>
          <ul className="mt-3 space-y-1 text-sm text-zinc-300">
            {sources.map((s) => (
              <li key={s.source}>
                {s.source === 'ig' ? 'Instagram' : s.source}: {s.signups}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
