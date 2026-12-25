'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Download, Mail, PenLine, Users } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { Avatar, Empty, List, PILL, PILL_QUIET, Pills, Row, SearchField, Tag } from '@/components/admin/ui'
import { useIsNativeApp } from '@/hooks/useIsNativeApp'
import { GROUPS, GUIDE_GROUPS, GUIDE_LABELS, findGroup, type Contact } from '@/app/lib/contacts-shared'
import ContactSheet from './ContactSheet'
import SentEmails from './SentEmails'
import { call, people, shortDate } from './api'

// Everyone CMPD can email, in groups. Super admin only: /platform checks the
// role before drawing anything, and the API checks it again before answering.

const SHOWN = 100

/** What to say about someone in one or two words. */
function describe(c: Contact): string {
  if (c.client === 'current') return c.buyer ? 'Bought a program' : 'Client'
  if (c.client === 'past') return 'Past client'
  if (c.guides.length) return `${GUIDE_LABELS[c.guides[0].guide] ?? 'Free'} guide`
  return 'Enquiry'
}

/** A cell that opens safely in Excel or Sheets, whatever someone typed as their name. */
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`

function exportCsv(contacts: Contact[], group: string) {
  const yes = (b: boolean) => (b ? 'yes' : 'no')
  const rows = [
    ['Name', 'Email', 'Type', 'Free guides', 'Bought a program', 'Since', 'Tips', 'Offers', 'App news'],
    ...contacts.map((c) => [
      c.name ?? '', c.email, describe(c), c.guides.map((g) => GUIDE_LABELS[g.guide] ?? g.guide).join(', '), yes(c.buyer), c.since.slice(0, 10),
      yes(c.prefs.tips), yes(c.prefs.offers), yes(c.prefs.news),
    ]),
  ]
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `cmpd-${group.replace(':', '-')}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ContactsPage() {
  const native = useIsNativeApp()
  const { data, error, mutate } = useSWR('admin:contacts', () => call<{ contacts: Contact[]; ready: boolean }>('/api/admin/contacts'))
  const [view, setView] = useState<'people' | 'emails'>('people')
  const [group, setGroup] = useState('everyone')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(SHOWN)
  const [open, setOpen] = useState<string | null>(null)

  const contacts = useMemo(() => data?.contacts ?? [], [data])
  const inGroup = useMemo(() => contacts.filter(findGroup(group)?.match ?? (() => true)), [contacts, group])
  const q = search.trim().toLowerCase()
  const shown = q ? inGroup.filter((c) => c.email.includes(q) || (c.name ?? '').toLowerCase().includes(q)) : inGroup
  const count = (match: (c: Contact) => boolean) => contacts.filter(match).length
  const pick = (value: string) => {
    setGroup(value)
    setLimit(SHOWN)
  }

  if (error) return <Empty icon={<Users className="w-7 h-7" />} title="Contacts did not load" detail={error.message} />
  if (!data) return <AppLoading />

  const sheetContact = contacts.find((c) => c.email === open) ?? null

  return (
    <>
      <AdminHeader
        title="Contacts"
        subtitle={people(contacts.length)}
        action={
          <Link href={`/platform/contacts/email?to=${group === 'enquiries' ? 'everyone' : group}`} className={PILL}>
            <PenLine className="w-4 h-4" />
            Write email
          </Link>
        }
      />

      {!data.ready && (
        <p className="rounded-3xl bg-yellow-400/10 text-yellow-200 text-[15px] p-5 mb-4">
          The new tables are not in the database yet. Clients and enquiries show here, but guide sign-ups, opt-outs and sending start once they are.
        </p>
      )}

      <Pills
        options={[{ value: 'people', label: 'People' }, { value: 'emails', label: 'Emails' }]}
        value={view}
        onChange={setView}
      />

      {view === 'emails' ? (
        <SentEmails ready={data.ready} />
      ) : (
        <div className="mt-4 space-y-4">
          <SearchField value={search} onChange={setSearch} placeholder="Search by name or email" />
          <Pills options={GROUPS.map((g) => ({ value: g.value, label: g.label, count: count(g.match) }))} value={group.startsWith('guide:') ? 'guides' : group} onChange={pick} />
          {group.startsWith('guide') && (
            <Pills
              options={[{ value: 'guides', label: 'All guides' }, ...GUIDE_GROUPS.map((g) => ({ value: g.value, label: g.label.replace(' guide', ''), count: count(g.match) }))]}
              value={group}
              onChange={pick}
            />
          )}

          {shown.length === 0 ? (
            <Empty icon={<Users className="w-7 h-7" />} title="Nobody here" detail={q ? 'No name or email matches that.' : 'People show up here as they join this group.'} />
          ) : (
            <>
              <List>
                {shown.slice(0, limit).map((c) => {
                  const off = !c.prefs.tips && !c.prefs.offers
                  return (
                    <Row
                      key={c.email}
                      onClick={() => setOpen(c.email)}
                      leading={<Avatar name={c.name ?? c.email} />}
                      title={c.name ?? c.email}
                      subtitle={c.email}
                      right={
                        <span className="flex items-center gap-3">
                          <span className="hidden sm:inline text-[13px] text-zinc-500">{shortDate(c.since)}</span>
                          <Tag tone={off ? 'red' : c.client === 'current' ? 'yellow' : 'plain'}>{off ? 'Unsubscribed' : describe(c)}</Tag>
                        </span>
                      }
                    />
                  )
                })}
              </List>
              <div className="flex flex-wrap justify-center gap-2">
                {shown.length > limit && (
                  <button type="button" className={PILL_QUIET} onClick={() => setLimit((l) => l + SHOWN)}>
                    Show more ({(shown.length - limit).toLocaleString()} left)
                  </button>
                )}
                {!native && (
                  <button type="button" className={PILL_QUIET} onClick={() => exportCsv(shown, group)}>
                    <Download className="w-4 h-4" />
                    Export {people(shown.length)}
                  </button>
                )}
              </div>
              {group === 'enquiries' && (
                <p className="text-[13px] text-zinc-500 px-1 flex gap-2">
                  <Mail className="w-4 h-4 shrink-0 mt-0.5" />
                  Injury enquiries only get replies about their injury, never tips or offers, unless they are also a client or asked for a guide.
                </p>
              )}
            </>
          )}
        </div>
      )}

      <ContactSheet
        contact={sheetContact}
        ready={data.ready}
        onClose={() => setOpen(null)}
        onSaved={(email, change) =>
          mutate({ ...data, contacts: contacts.map((c) => (c.email === email ? { ...c, ...change } : c)) }, { revalidate: false })
        }
      />
    </>
  )
}
