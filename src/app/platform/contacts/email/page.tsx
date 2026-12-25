'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { Check, Eye, Send } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { BUTTON, BUTTON_QUIET, Field, INPUT, PILL_QUIET, SELECT, Section, Sheet } from '@/components/admin/ui'
import { GROUPS, GUIDE_GROUPS, TEST_LIST, TOPIC_INFO, audienceFor, findGroup, type Contact, type ContactTopic } from '@/app/lib/contacts-shared'
import { call, people } from '../api'
import { sendAll, type Progress } from '../send'

// Write an email, send yourself a test, then send it to a group. The server
// holds the rules (see lib/campaigns.ts); this page just makes them easy.

type Draft = { topic: ContactTopic; audience: string; subject: string; body: string; button_label: string; button_url: string }

const EMPTY: Draft = { topic: 'tips', audience: 'everyone', subject: '', body: 'Hi {name},\n\n\n\nEddy', button_label: '', button_url: '' }
const wordsOf = (d: Draft) => JSON.stringify([d.topic, d.subject.trim(), d.body.trim(), d.button_label.trim(), d.button_url.trim()])
const SENDABLE = [...GROUPS, ...GUIDE_GROUPS].filter((g) => g.sendable !== false)

function Composer() {
  const router = useRouter()
  const params = useSearchParams()
  const { mutate } = useSWRConfig()
  const { data } = useSWR('admin:contacts', () => call<{ contacts: Contact[]; ready: boolean }>('/api/admin/contacts'))
  const [id, setId] = useState<string | null>(params.get('id'))
  const [loaded, setLoaded] = useState(!params.get('id') && !params.get('from'))
  const [d, setD] = useState<Draft>(() => {
    const to = params.get('to') ?? ''
    return { ...EMPTY, audience: SENDABLE.some((g) => g.value === to) ? to : 'everyone' }
  })
  const [tested, setTested] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'test' | 'preview' | 'send' | 'delete' | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  /** It broke off part way: what went wrong. */
  const [stopped, setStopped] = useState<string | null>(null)

  useEffect(() => {
    // ?from is an email that already went out, used as the start of a new one.
    const from = params.get('from')
    const draftId = params.get('id') ?? from
    if (!draftId) return
    let live = true
    call<{ campaign: Draft & { status: string; button_label: string | null; button_url: string | null }; tested: boolean }>(`/api/admin/campaigns/${draftId}`)
      .then(({ campaign: c, tested: ok }) => {
        if (!live) return
        if (!from && c.status !== 'draft') return router.replace('/platform/contacts')
        const next = { topic: c.topic, audience: from ? 'everyone' : c.audience, subject: c.subject, body: c.body, button_label: c.button_label ?? '', button_url: c.button_url ?? '' }
        setD(next)
        if (ok && !from) setTested(wordsOf(next))
        setLoaded(true)
      })
      .catch((e) => live && setNote({ ok: false, text: e.message }))
    return () => { live = false }
    // Only on arrival: saving a new draft changes the address bar, not the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const audience = useMemo(() => {
    const group = findGroup(d.audience)
    return data && group ? audienceFor(data.contacts, group, d.topic) : null
  }, [data, d.audience, d.topic])

  const set = (change: Partial<Draft>) => {
    setD((prev) => ({ ...prev, ...change }))
    setNote(null)
  }

  const run = async (what: NonNullable<typeof busy>, job: () => Promise<void>) => {
    setBusy(what)
    setNote(null)
    try {
      await job()
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(null)
    }
  }

  const save = async (): Promise<string> => {
    const { campaign } = await call<{ campaign: { id: string } }>(id ? `/api/admin/campaigns/${id}` : '/api/admin/campaigns', id ? 'PUT' : 'POST', d)
    if (!id) {
      setId(campaign.id)
      window.history.replaceState(null, '', `/platform/contacts/email?id=${campaign.id}`)
    }
    void mutate('admin:campaigns')
    return campaign.id
  }

  const sendTest = () =>
    run('test', async () => {
      const words = wordsOf(d)
      const { to } = await call<{ to: string }>(`/api/admin/campaigns/${await save()}/test`, 'POST')
      setTested(words)
      setNote({ ok: true, text: `Test sent to ${to}. Check it, then send it to everyone.` })
    })

  const sendNow = () =>
    run('send', async () => {
      const count = audience?.send.length ?? 0
      let started = false
      try {
        await sendAll(await save(), 'start', count, (p) => {
          started = true
          setProgress(p)
        })
      } catch (e) {
        if (!started) {
          // Nothing went: back to the draft, with the list read again.
          setConfirming(false)
          void mutate('admin:contacts')
          throw e
        }
        setStopped((e as Error).message)
      }
      void mutate('admin:campaigns')
    })

  if (!data || !loaded) return note ? <p className="text-red-300 px-1 pt-4">{note.text}</p> : <AppLoading />

  const n = audience?.send.length ?? 0
  const toTestList = d.audience === TEST_LIST
  const isTested = toTestList || tested === wordsOf(d)
  const left = audience
    ? [
        audience.inGuideEmails > 0 && `${audience.inGuideEmails} still getting the free guide emails`,
        audience.optedOut > 0 && `${audience.optedOut} opted out`,
        audience.notAgreed > 0 && (d.topic === 'news' ? `${audience.notAgreed} without a CMPD account` : `${audience.notAgreed} who only sent an injury form`),
      ].filter(Boolean)
    : []

  // Sent: nothing left to edit.
  if (progress && busy !== 'send' && !confirming) return null

  return (
    <div className="max-w-3xl mx-auto">
      <AdminHeader title="Write an email" />

      <div className="space-y-4">
        <Field label="Who gets it">
          <select value={d.audience} onChange={(e) => set({ audience: e.target.value })} className={SELECT}>
            {SENDABLE.map((g) => (
              <option key={g.value} value={g.value}>{g.label}</option>
            ))}
          </select>
        </Field>

        <div>
          <p className="text-[13px] text-zinc-400 mb-1.5 px-1">What kind of email is it</p>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {(Object.keys(TOPIC_INFO) as ContactTopic[]).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={d.topic === t}
                onClick={() => set({ topic: t })}
                className={`rounded-[22px] p-4 text-left active:scale-[0.98] transition-transform ${d.topic === t ? 'bg-yellow-400 text-black' : 'bg-white/[0.075] text-white'}`}
              >
                <span className="block text-[15px] font-semibold">{TOPIC_INFO[t].label}</span>
                <span className={`block text-[13px] mt-0.5 ${d.topic === t ? 'opacity-70' : 'text-zinc-400'}`}>{TOPIC_INFO[t].detail}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-3xl bg-white/[0.075] px-5 py-4">
          <p className="text-[17px] font-semibold text-white">{n === 0 ? 'Nobody would get this' : `${people(n)} will get it`}</p>
          {left.length > 0 && <p className="text-[13px] text-zinc-400 mt-1">Left out: {left.join(', ')}.</p>}
        </div>

        <Field label="Subject">
          <input value={d.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={200} placeholder="Three ways to fix a stiff lower back" className={INPUT} />
        </Field>
        <Field label="Message" hint="{name} turns into their first name. Leave an empty line to start a new paragraph.">
          <textarea value={d.body} onChange={(e) => set({ body: e.target.value })} rows={12} maxLength={20000} className={`${INPUT} leading-relaxed resize-y`} />
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Button (optional)">
            <input value={d.button_label} onChange={(e) => set({ button_label: e.target.value })} maxLength={60} placeholder="See the program" className={INPUT} />
          </Field>
          <Field label="Button link">
            <input type="url" inputMode="url" autoCapitalize="none" value={d.button_url} onChange={(e) => set({ button_url: e.target.value })} placeholder="https://cmpdcollective.com/..." className={INPUT} />
          </Field>
        </div>

        {note && (
          <p role="status" className={`text-[15px] px-1 flex gap-2 ${note.ok ? 'text-yellow-400' : 'text-red-300'}`}>
            {note.ok && <Check className="w-5 h-5 shrink-0" />}
            {note.text}
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
          {!toTestList && (
            <button type="button" className={isTested ? BUTTON_QUIET : BUTTON} disabled={busy !== null || !data.ready} onClick={sendTest}>
              {busy === 'test' ? 'Sending' : isTested ? 'Send me another test' : 'Send me a test'}
            </button>
          )}
          <button type="button" className={isTested ? BUTTON : BUTTON_QUIET} disabled={busy !== null || !isTested || n === 0} onClick={() => setConfirming(true)}>
            <Send className="w-[18px] h-[18px]" />
            {n === 0 ? 'Send' : `Send to ${people(n)}`}
          </button>
        </div>
        {!isTested && <p className="text-[13px] text-zinc-500 px-1">You can send it once you have had a test of this exact version.</p>}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className={PILL_QUIET}
            disabled={busy !== null}
            onClick={() => run('preview', async () => setPreview(await call('/api/admin/campaigns/preview', 'POST', d)))}
          >
            <Eye className="w-4 h-4" />
            Preview
          </button>
          <button type="button" className={PILL_QUIET} disabled={busy !== null || !data.ready} onClick={() => run('save', async () => { await save(); setNote({ ok: true, text: 'Draft saved.' }) })}>
            Save draft
          </button>
          {id && (
            <button
              type="button"
              className={PILL_QUIET}
              disabled={busy !== null}
              onClick={() => run('delete', async () => {
                await call(`/api/admin/campaigns/${id}`, 'DELETE')
                void mutate('admin:campaigns')
                router.replace('/platform/contacts')
              })}
            >
              Delete draft
            </button>
          )}
        </div>
      </div>

      <Sheet open={preview !== null} onClose={() => setPreview(null)} title={preview?.subject ?? ''}>
        {/* No scripts and no access to the app: it is only a picture of the email. */}
        <iframe title="Email preview" sandbox="" srcDoc={preview?.html} className="w-full h-[60dvh] rounded-2xl bg-[#0a0a0a]" />
      </Sheet>

      <Sheet
        open={confirming}
        onClose={() => {
          if (busy === 'send') return
          setConfirming(false)
          if (progress) router.replace('/platform/contacts')
        }}
        title={progress && busy !== 'send' ? (progress.failed || progress.queued || stopped ? 'Not everyone got it' : 'Sent') : `Send to ${people(n)}?`}
      >
        {progress ? (
          <>
            <p className="text-[15px] text-zinc-300 px-1">
              {busy === 'send'
                ? `${progress.sent} sent, ${progress.queued} to go. Keep this open.`
                : `It went to ${people(progress.sent)}.${progress.skipped ? ` ${progress.skipped} unsubscribed first, so they were skipped.` : ''}`}
            </p>
            {progress.failed > 0 && <p className="text-[15px] text-red-300 px-1 mt-2">{people(progress.failed)} did not get it: {progress.error}. You can try again from Contacts, Emails.</p>}
            {(stopped || progress.queued > 0) && busy !== 'send' && (
              <p className="text-[15px] text-red-300 px-1 mt-2">{stopped ? `${stopped} ` : ''}{progress.queued > 0 && `${people(progress.queued)} still to go. Finish it from Contacts, Emails.`}</p>
            )}
            {progress.sending > 0 && busy !== 'send' && <p className="text-[15px] text-yellow-200 px-1 mt-2">{people(progress.sending)} could not be confirmed. It will not be sent to them again.</p>}
            {busy !== 'send' && <button type="button" className={`${BUTTON} mt-5`} onClick={() => router.replace('/platform/contacts')}>Done</button>}
          </>
        ) : (
          <>
            <Section title={d.subject} className="">
              <p className="text-[15px] text-zinc-400 px-1">
                {TOPIC_INFO[d.topic].label}, to {(findGroup(d.audience)?.label ?? '').toLowerCase()}. It goes out straight away and cannot be taken back.
              </p>
            </Section>
            <button type="button" className={`${BUTTON} mt-5`} disabled={busy !== null} onClick={sendNow}>
              {busy === 'send' ? 'Sending' : 'Send it now'}
            </button>
            <button type="button" className={`${BUTTON_QUIET} mt-2.5`} disabled={busy !== null} onClick={() => setConfirming(false)}>Not yet</button>
          </>
        )}
      </Sheet>
    </div>
  )
}

export default function WriteEmailPage() {
  return (
    <Suspense fallback={<AppLoading />}>
      <Composer />
    </Suspense>
  )
}
