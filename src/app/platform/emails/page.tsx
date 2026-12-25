'use client'

import { useEffect, useState } from 'react'
import { Mail, RefreshCw } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { Empty, INPUT, List, PILL_QUIET, Pills, Section, Tag, Toggle } from '@/components/admin/ui'
import { apiFetch } from '@/app/lib/api'

type TemplateSetting = {
  name: string
  enabled: boolean
  description: string | null
  updated_at: string
}

type ResendEmail = {
  id: string
  to: string[] | string
  from: string
  subject: string
  created_at: string
  last_event?: string | null
  tags?: { name: string; value: string }[] | null
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return iso
  const diffSec = Math.round((Date.now() - then) / 1000)
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.round(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.round(diffHr / 24)
  if (diffDay < 30) return `${diffDay}d ago`
  return new Date(iso).toLocaleDateString()
}

/** "client_invite" as "Client invite". */
const labelOf = (name: string) => (name.charAt(0).toUpperCase() + name.slice(1)).replace(/_/g, ' ').replace('followups', 'follow-ups')

export default function EmailsPage() {
  const [loading, setLoading] = useState(true)
  const [templates, setTemplates] = useState<TemplateSetting[]>([])
  const [emails, setEmails] = useState<ResendEmail[]>([])
  const [emailsError, setEmailsError] = useState<string | null>(null)
  const [refreshingEmails, setRefreshingEmails] = useState(false)
  const [savingName, setSavingName] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState('')
  const [replyToInput, setReplyToInput] = useState('')
  const [replyToSaving, setReplyToSaving] = useState(false)
  const [replyToSavedAt, setReplyToSavedAt] = useState<number | null>(null)
  const [replyToError, setReplyToError] = useState<string | null>(null)
  const [templateFilter, setTemplateFilter] = useState<string>('all')

  async function loadReplyTo() {
    try {
      const res = await apiFetch('/api/admin/email-settings/reply-to', { cache: 'no-store' })
      const json = await res.json()
      if (res.ok) {
        setReplyTo(json.reply_to || '')
        setReplyToInput(json.reply_to || '')
      }
    } catch {
      // ignore — fallback handled server-side anyway
    }
  }

  async function saveReplyTo() {
    const next = replyToInput.trim()
    if (!next || next === replyTo) return
    const prev = replyTo
    setReplyToError(null)
    setReplyToSaving(true)
    setReplyTo(next) // optimistic
    try {
      const res = await apiFetch('/api/admin/email-settings/reply-to', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reply_to: next }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'save failed')
      setReplyTo(json.reply_to || next)
      setReplyToInput(json.reply_to || next)
      setReplyToSavedAt(Date.now())
      setTimeout(() => setReplyToSavedAt(null), 2500)
    } catch (e) {
      setReplyTo(prev) // rollback
      setReplyToInput(prev)
      setReplyToError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setReplyToSaving(false)
    }
  }

  async function loadTemplates() {
    const res = await apiFetch('/api/admin/email-settings', { cache: 'no-store' })
    const json = await res.json()
    if (res.ok) setTemplates(json.data || [])
  }

  async function loadEmails() {
    setRefreshingEmails(true)
    try {
      const res = await apiFetch('/api/admin/emails?limit=50', { cache: 'no-store' })
      const json = await res.json()
      setEmails(json.data || [])
      setEmailsError(json.error || null)
    } catch (e) {
      setEmailsError(e instanceof Error ? e.message : 'Failed to load')
    } finally {
      setRefreshingEmails(false)
    }
  }

  useEffect(() => {
    (async () => {
      await Promise.all([loadTemplates(), loadEmails(), loadReplyTo()])
      setLoading(false)
    })()
  }, [])

  async function toggleTemplate(name: string, nextEnabled: boolean) {
    const prev = templates
    setSavingName(name)
    setTemplates(ts => ts.map(t => (t.name === name ? { ...t, enabled: nextEnabled } : t)))
    try {
      const res = await apiFetch(`/api/admin/email-settings/${encodeURIComponent(name)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      })
      if (!res.ok) throw new Error('save failed')
      const json = await res.json()
      setTemplates(ts => ts.map(t => (t.name === name ? json.data : t)))
    } catch {
      setTemplates(prev)
      alert('Failed to update template')
    } finally {
      setSavingName(null)
    }
  }

  if (loading) return <AppLoading />

  const shown = emails.filter((e) => templateFilter === 'all' || e.tags?.find((t) => t.name === 'template')?.value === templateFilter)

  return (
    <>
      <AdminHeader title="Account emails" subtitle="What the app sends by itself. Emails you write are in Contacts." />

      <div className="lg:grid lg:grid-cols-2 lg:gap-x-6 lg:items-start">
        <Section title="Turned on" className="">
          {templates.length === 0 ? (
            <Empty icon={<Mail className="w-7 h-7" />} title="No emails set up" />
          ) : (
            <List>
              {templates.map((t) => (
                <div key={t.name} className="flex items-center gap-4 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium text-white">{labelOf(t.name)}</p>
                    {t.description && <p className="text-[13px] text-zinc-400 mt-0.5">{t.description}</p>}
                  </div>
                  <Toggle label={labelOf(t.name)} on={t.enabled} disabled={savingName === t.name} onChange={(on) => toggleTemplate(t.name, on)} />
                </div>
              ))}
            </List>
          )}
        </Section>

        <Section title="Replies go to" className="mt-7 lg:mt-0">
          <div className="flex gap-2">
            <input
              type="email"
              value={replyToInput}
              onChange={(e) => setReplyToInput(e.target.value)}
              placeholder="contact@cmpdcollective.com"
              aria-label="Replies go to"
              className={INPUT}
            />
            <button
              type="button"
              onClick={saveReplyTo}
              disabled={replyToSaving || !replyToInput.trim() || replyToInput.trim() === replyTo}
              className="shrink-0 px-5 rounded-full bg-yellow-400 text-black text-[15px] font-semibold active:scale-95 transition-transform disabled:opacity-40"
            >
              {replyToSaving ? 'Saving' : replyToSavedAt ? 'Saved' : 'Save'}
            </button>
          </div>
          <p className={`text-[13px] mt-2 px-1 ${replyToError ? 'text-red-300' : 'text-zinc-500'}`}>
            {replyToError ?? 'When a client replies to any email from the app, it lands here.'}
          </p>
        </Section>
      </div>

      <Section
        title="Recently sent"
        right={
          <button type="button" onClick={loadEmails} disabled={refreshingEmails} className={PILL_QUIET}>
            <RefreshCw className={`w-4 h-4 ${refreshingEmails ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      >
        <Pills options={[{ value: 'all', label: 'All' }, ...templates.map((t) => ({ value: t.name, label: labelOf(t.name) }))]} value={templateFilter} onChange={setTemplateFilter} />
        {emailsError && <p className="rounded-3xl bg-red-500/10 text-red-200 text-[15px] p-4 mt-4">Resend did not answer: {emailsError}</p>}
        <div className="mt-4">
          {shown.length === 0 ? (
            !emailsError && <Empty icon={<Mail className="w-7 h-7" />} title="Nothing sent lately" detail={templateFilter === 'all' ? undefined : 'No recent emails of this kind.'} />
          ) : (
            <List>
              {shown.map((e) => {
                const status = (e.last_event || 'sent').toLowerCase()
                return (
                  <a key={e.id} href={`https://resend.com/emails/${e.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-4 py-3.5 active:bg-white/[0.05] transition-colors">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium text-white truncate">{e.subject}</span>
                      <span className="block text-[13px] text-zinc-400 truncate mt-0.5">{Array.isArray(e.to) ? e.to.join(', ') : e.to}, {relativeTime(e.created_at)}</span>
                    </span>
                    <Tag tone={/bounce|fail|complain/.test(status) ? 'red' : /open|click/.test(status) ? 'yellow' : 'plain'}>{status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ')}</Tag>
                  </a>
                )
              })}
            </List>
          )}
        </div>
      </Section>
    </>
  )
}
