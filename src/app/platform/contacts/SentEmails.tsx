'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Mail } from 'lucide-react'
import AppLoading from '@/components/AppLoading'
import { Empty, List, PILL, PILL_QUIET, Row, Sheet, Tag } from '@/components/admin/ui'
import { findGroup, TOPIC_INFO, type ContactTopic } from '@/app/lib/contacts-shared'
import { call, people, shortDate } from './api'
import { sendAll, type Progress } from './send'

type Item = {
  id: string
  topic: ContactTopic
  audience: string
  subject: string
  body: string
  status: 'draft' | 'sending' | 'sent'
  created_at: string
  sent_at: string | null
  progress: Progress | null
}

/** Drafts, and everything that has gone out. */
export default function SentEmails({ ready }: { ready: boolean }) {
  const router = useRouter()
  const { data, error, mutate } = useSWR(ready ? 'admin:campaigns' : null, () => call<{ campaigns: Item[] }>('/api/admin/campaigns'))
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  if (!ready) return <div className="mt-4"><Empty icon={<Mail className="w-7 h-7" />} title="Not switched on yet" detail="Emails you write show up here once the new tables are in the database." /></div>
  if (error) return <div className="mt-4"><Empty icon={<Mail className="w-7 h-7" />} title="Your emails did not load" detail={error.message} /></div>
  if (!data) return <AppLoading />
  if (data.campaigns.length === 0) {
    return <div className="mt-4"><Empty icon={<Mail className="w-7 h-7" />} title="No emails yet" detail="Press Write email to send your first one." /></div>
  }

  const open = data.campaigns.find((c) => c.id === openId) ?? null
  const p = open?.progress

  const carryOn = async (step: 'next' | 'retry') => {
    if (!open) return
    setBusy(true)
    setProblem(null)
    try {
      await sendAll(open.id, step)
    } catch (e) {
      setProblem((e as Error).message)
    }
    await mutate()
    setBusy(false)
  }

  return (
    <div className="mt-4">
      <List>
        {data.campaigns.map((c) => (
          <Row
            key={c.id}
            onClick={() => (c.status === 'draft' ? router.push(`/platform/contacts/email?id=${c.id}`) : setOpenId(c.id))}
            title={c.subject}
            subtitle={
              c.status === 'draft'
                ? `Started ${shortDate(c.created_at)}`
                : `${findGroup(c.audience)?.label ?? c.audience}, ${people(c.progress?.sent ?? 0)}, ${shortDate(c.sent_at ?? c.created_at)}`
            }
            right={
              c.status === 'draft' ? <Tag tone="yellow">Draft</Tag>
              : c.progress?.failed ? <Tag tone="red">{c.progress.failed} failed</Tag>
              : c.status === 'sending' ? <Tag tone="yellow">Not finished</Tag>
              : <Tag>Sent</Tag>
            }
          />
        ))}
      </List>

      <Sheet open={open !== null} onClose={() => { setOpenId(null); setProblem(null) }} title={open?.subject ?? ''}>
        {open && p && (
          <>
            <p className="text-[15px] text-zinc-400 px-1 -mt-2">
              {TOPIC_INFO[open.topic].label} to {(findGroup(open.audience)?.label ?? open.audience).toLowerCase()}, {shortDate(open.sent_at ?? open.created_at)}
            </p>
            <div className="mt-4 rounded-3xl bg-white/[0.06] p-4 space-y-1.5 text-[15px] text-zinc-300">
              <p>Sent to {people(p.sent)}.</p>
              {p.queued > 0 && <p>{people(p.queued)} still to go.</p>}
              {p.skipped > 0 && <p>{people(p.skipped)} unsubscribed before their turn, so they were skipped.</p>}
              {p.failed > 0 && <p className="text-red-300">{people(p.failed)} failed: {p.error}</p>}
              {p.sending > 0 && !busy && <p className="text-yellow-200">{people(p.sending)} not confirmed. It may have reached them, so it will not be sent to them again.</p>}
            </div>
            {problem && <p className="text-[15px] text-red-300 mt-3 px-1">{problem}</p>}
            <div className="flex flex-wrap gap-2 mt-4">
              {p.queued > 0 && <button type="button" className={PILL} disabled={busy} onClick={() => carryOn('next')}>{busy ? 'Sending' : 'Finish sending'}</button>}
              {p.failed > 0 && <button type="button" className={PILL_QUIET} disabled={busy} onClick={() => carryOn('retry')}>{busy ? 'Sending' : 'Try the failed ones again'}</button>}
              <button type="button" className={PILL_QUIET} disabled={busy} onClick={() => router.push(`/platform/contacts/email?from=${open.id}`)}>Use again</button>
            </div>
            <p className="mt-5 rounded-3xl bg-white/[0.06] p-4 text-[15px] text-zinc-300 whitespace-pre-wrap break-words">{open.body}</p>
          </>
        )}
      </Sheet>
    </div>
  )
}
