'use client'

import { useEffect, useState, use } from 'react'
import { AlertTriangle, Inbox, Loader2, Mail, Phone } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import { Empty, INPUT, PILL, PILL_QUIET, Pills, Section } from '@/components/admin/ui'
import { apiFetch } from '@/app/lib/api'
import {
  INTAKE_STATUSES,
  areaList,
  answerList,
  fullName,
  type IntakeStatus,
  type IntakeSubmission,
} from '@/app/lib/intake'

// One enquiry, in full.
//
// The questions are rendered from the labels that came with the submission
// rather than from a copy of the form held here, so changing the questions on
// the landing site needs no deploy of this app.

export default function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [s, setS] = useState<IntakeSubmission | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiFetch(`/api/enquiries/${id}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) { setError(d.error); return }
        setS(d.submission)
        setNotes(d.submission?.notes ?? '')
      })
      .catch(() => setError('Could not load the enquiry'))
      .finally(() => setLoading(false))
  }, [id])

  async function save(patch: { status?: IntakeStatus; notes?: string }) {
    setSaving(true)
    try {
      const r = await apiFetch(`/api/enquiries/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const d = await r.json()
      if (d.error) { setError(d.error); return }
      setS(d.submission)
      setSavedAt(Date.now())
    } catch {
      setError('Could not save')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading
      </p>
    )
  }

  if (error || !s) return <Empty icon={<Inbox className="w-7 h-7" />} title="Enquiry did not load" detail={error ?? 'It was not found.'} />

  const answers = answerList(s.answers)
  const sent = new Date(s.created_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

  return (
    <div className="max-w-3xl mx-auto">
      <AdminHeader title={fullName(s)} subtitle={[areaList(s.areas), sent].filter(Boolean).join(', ')} />

      <div className="flex flex-wrap gap-2">
        {s.phone && (
          <a href={`tel:${s.phone}`} className={PILL}>
            <Phone className="h-4 w-4" /> {s.phone}
          </a>
        )}
        {s.email && (
          <a href={`mailto:${s.email}`} className={PILL_QUIET}>
            <Mail className="h-4 w-4" /> {s.email}
          </a>
        )}
      </div>

      {s.red_flags.length > 0 && (
        <div className="mt-5 rounded-3xl bg-red-500/10 p-5">
          <p className="flex items-center gap-2 text-[17px] font-semibold text-red-300">
            <AlertTriangle className="h-5 w-5" /> Screening flag
          </p>
          <p className="mt-2 text-[15px] text-red-200/90">Answered yes to:</p>
          <ul className="mt-1 list-inside list-disc text-[15px] text-red-200/90">
            {s.red_flags.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <p className="mt-3 text-[15px] text-zinc-400">
            Read this before booking. These are the ones that point at something a training program cannot fix.
          </p>
        </div>
      )}

      <Section title="Status" right={saving ? 'Saving' : savedAt ? 'Saved' : undefined}>
        <Pills options={INTAKE_STATUSES.map((st) => ({ value: st.value, label: st.label }))} value={s.status} onChange={(status) => { if (!saving) void save({ status }) }} />
      </Section>

      <Section title="Notes">
        <textarea
          value={notes}
          rows={4}
          aria-label="Notes"
          placeholder="What you agreed on the call, what you sent them, anything to remember."
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== (s.notes ?? '') && save({ notes })}
          className={`${INPUT} resize-y`}
        />
        <p className="mt-2 text-[13px] text-zinc-500 px-1">Saves when you tap away.</p>
      </Section>

      <Section title="What they said">
        <dl className="rounded-3xl bg-white/[0.075] divide-y divide-white/[0.06]">
          {answers.map((a) => (
            <div key={a.name} className="px-4 py-3.5">
              <dt className="text-[13px] text-zinc-400">{a.label}</dt>
              <dd className="mt-1 whitespace-pre-wrap text-[15px] text-white">{a.value || <span className="text-zinc-500">Blank</span>}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  )
}
