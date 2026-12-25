'use client'

import { useState } from 'react'
import Link from 'next/link'
import { PILL_QUIET, Sheet, Tag, Toggle } from '@/components/admin/ui'
import { GUIDE_LABELS, TOPIC_INFO, eligible, type Contact, type ContactTopic } from '@/app/lib/contacts-shared'
import { call, shortDate } from './api'

type Change = Pick<Contact, 'prefs' | 'lockedByPerson'> & { inGuideEmails?: boolean }

/** One person: where we know them from, and what they get emailed about. */
export default function ContactSheet({
  contact: c,
  ready,
  onClose,
  onSaved,
}: {
  contact: Contact | null
  ready: boolean
  onClose: () => void
  onSaved: (email: string, change: Change) => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!c) return null

  const save = async (topic: ContactTopic | 'all', on: boolean) => {
    setSaving(true)
    setError(null)
    try {
      const r = await call<Change>('/api/admin/contacts/preferences', 'PATCH', { email: c.email, topic, on })
      onSaved(c.email, { ...r, ...(!r.prefs.tips && !r.prefs.offers ? { inGuideEmails: false } : {}) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const topics = (Object.keys(TOPIC_INFO) as ContactTopic[]).filter((t) => eligible(c, t))
  const anyOn = topics.some((t) => c.prefs[t])

  return (
    <Sheet open onClose={() => { setError(null); onClose() }} title={c.name ?? c.email}>
      <div className="px-1 -mt-2">
        <a href={`mailto:${c.email}`} className="text-[15px] text-yellow-400 break-all">{c.email}</a>
        <div className="flex flex-wrap gap-2 mt-3">
          {c.client && <Tag tone={c.client === 'current' ? 'yellow' : 'plain'}>{c.client === 'current' ? 'Client' : 'Past or paused client'}</Tag>}
          {c.buyer && <Tag>Bought a program</Tag>}
          {c.onTestList && <Tag>Test list</Tag>}
          {c.guides.map((g) => <Tag key={g.guide}>{GUIDE_LABELS[g.guide] ?? g.guide} guide, {shortDate(g.at)}</Tag>)}
          {c.enquiry && <Tag>Enquiry, {shortDate(c.enquiry.at)}</Tag>}
        </div>
        {c.inGuideEmails && <p className="text-[13px] text-zinc-400 mt-3">Still getting the free guide emails, so other emails skip them until those finish.</p>}
      </div>

      {topics.length > 0 ? (
        <div className="mt-5 rounded-3xl bg-white/[0.06] divide-y divide-white/[0.06]">
          {topics.map((t) => (
            <div key={t} className="flex items-center gap-3 px-4 py-3.5">
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-medium text-white">{TOPIC_INFO[t].label}</p>
                <p className="text-[13px] text-zinc-400">{!c.prefs[t] && c.lockedByPerson ? 'They turned this off themselves' : TOPIC_INFO[t].detail}</p>
              </div>
              <Toggle
                label={TOPIC_INFO[t].label}
                on={c.prefs[t]}
                disabled={!ready || saving || (!c.prefs[t] && c.lockedByPerson)}
                onChange={(on) => save(t, on)}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-5 rounded-3xl bg-white/[0.06] p-4 text-[15px] text-zinc-400">
          They sent an injury form and nothing else, so they do not get tips or offers. Reply to them from Enquiries.
        </p>
      )}
      <p className="text-[13px] text-zinc-500 mt-3 px-1">Password, account and program emails always send.</p>
      {error && <p className="text-[15px] text-red-300 mt-3 px-1">{error}</p>}

      <div className="flex flex-wrap gap-2 mt-5">
        {c.userId && <Link href={`/users/${c.userId}`} className={PILL_QUIET}>Open client</Link>}
        {c.enquiry && <Link href={`/enquiries/${c.enquiry.id}`} className={PILL_QUIET}>Open enquiry</Link>}
        {anyOn && (
          <button type="button" disabled={!ready || saving} onClick={() => save('all', false)} className={PILL_QUIET}>
            They asked to unsubscribe
          </button>
        )}
      </div>
    </Sheet>
  )
}
