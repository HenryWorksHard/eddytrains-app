'use client'

import useSWR from 'swr'
import { BookOpen } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { Empty, List, Row, Section } from '@/components/admin/ui'
import { GUIDE_LABELS } from '@/app/lib/contacts-shared'
import { call } from '../contacts/api'

// Free guide sign-ups and the sales they led to, per guide. A sale counts when
// the same email bought any program after asking for that guide.

type Stat = { guide: string; signups: number; last30: number; emailing: number; unsubscribed: number; bought: number }

const rate = (bought: number, signups: number) => (signups ? `${Math.round((bought / signups) * 100)}%` : '0%')
const count = (n: number) => `${n} ${n === 1 ? 'sign-up' : 'sign-ups'}`

const Figure = ({ value, label, strong }: { value: string | number; label: string; strong?: boolean }) => (
  <div className="min-w-0">
    <p className={`text-[17px] font-bold tabular-nums ${strong ? 'text-yellow-400' : 'text-white'}`}>{value}</p>
    <p className="text-[13px] text-zinc-400 leading-snug">{label}</p>
  </div>
)

export default function GuidesPage() {
  const { data, error } = useSWR('admin:guides', () => call<{ rows: Stat[]; sources: { source: string; signups: number }[] }>('/api/admin/guide-stats'))

  if (error) return <Empty icon={<BookOpen className="w-7 h-7" />} title="Sign-ups did not load" detail={error.message} />
  if (!data) return <AppLoading />

  const signups = data.rows.reduce((t, r) => t + r.signups, 0)
  const bought = data.rows.reduce((t, r) => t + r.bought, 0)

  return (
    <>
      <AdminHeader title="Free guides" subtitle={`${count(signups)}, ${bought} bought a program after (${rate(bought, signups)})`} />
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {data.rows.map((r) => (
          <div key={r.guide} className="rounded-3xl bg-white/[0.075] p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-white">{GUIDE_LABELS[r.guide] ?? r.guide}</h2>
              <p className="text-sm text-zinc-400 tabular-nums">{count(r.signups)}</p>
            </div>
            <div className="grid grid-cols-4 gap-3 mt-4">
              <Figure value={r.last30} label="last 30 days" />
              <Figure value={r.emailing} label="in emails" />
              <Figure value={r.unsubscribed} label="opted out" />
              <Figure value={r.bought} label={`bought, ${rate(r.bought, r.signups)}`} strong={r.bought > 0} />
            </div>
          </div>
        ))}
      </div>
      {data.sources.length > 0 && (
        <Section title="Where they came from">
          <List>
            {data.sources.map((s) => (
              <Row key={s.source} title={s.source === 'ig' ? 'Instagram' : s.source === 'direct' ? 'Straight to the page' : s.source} right={count(s.signups)} />
            ))}
          </List>
        </Section>
      )}
    </>
  )
}
