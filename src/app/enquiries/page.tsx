'use client'

import { useEffect, useState } from 'react'
import { Inbox, Loader2 } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import { Avatar, Empty, List, Pills, Row, Tag } from '@/components/admin/ui'
import { apiFetch } from '@/app/lib/api'
import { INTAKE_STATUSES, areaList, fullName, type IntakeStatus } from '@/app/lib/intake'

// Injury enquiries from the landing page.
//
// These are not clients yet: somebody filled in the injury form on
// cmpdcollective.com and is waiting to hear back. The job of this page is to
// make "who has not been answered" obvious at a glance, which is why New is
// the default filter and the screening flag is on the row rather than inside.

type Row = {
  id: string
  created_at: string
  status: IntakeStatus
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  areas: string[]
  red_flags: string[]
}

function since(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `${Math.max(mins, 0)}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
}

export default function EnquiriesPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [filter, setFilter] = useState<IntakeStatus | 'all'>('new')
  const [loading, setLoading] = useState(true)
  const [notSetUp, setNotSetUp] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setLoading(true)
    apiFetch(`/api/enquiries?status=${filter}`)
      .then((r) => r.json())
      .then((d) => {
        if (!live) return
        if (d.error) { setError(d.error); return }
        setRows(d.submissions ?? [])
        setCounts(d.counts ?? {})
        setNotSetUp(!!d.notSetUp)
        setError(null)
      })
      .catch(() => live && setError('Could not load enquiries'))
      .finally(() => live && setLoading(false))
    return () => { live = false }
  }, [filter])

  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  return (
    <>
      <AdminHeader title="Enquiries" subtitle="Injury forms from the website. These people are waiting on a call." />

      {notSetUp && (
        <p className="rounded-3xl bg-yellow-400/10 text-yellow-200 text-[15px] p-5 mb-4">
          The enquiries table is not in the database yet, so nothing can arrive here.
        </p>
      )}

      {/* New first, because that is the only one with work in it. */}
      <Pills
        options={[{ value: 'all' as const, label: 'All' }, ...INTAKE_STATUSES].map((s) => ({
          value: s.value as IntakeStatus | 'all',
          label: s.label,
          count: s.value === 'all' ? total : counts[s.value] ?? 0,
        }))}
        value={filter}
        onChange={setFilter}
      />

      <div className="mt-4">
        {error ? (
          <Empty icon={<Inbox className="w-7 h-7" />} title="Enquiries did not load" detail={error} />
        ) : loading ? (
          <p className="flex items-center justify-center gap-2 py-16 text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading
          </p>
        ) : rows.length === 0 ? (
          <Empty
            icon={<Inbox className="w-7 h-7" />}
            title={filter === 'new' && total > 0 ? 'Nothing new' : 'Nothing here'}
            detail={filter === 'new' ? (total > 0 ? 'Everything has been picked up.' : 'No enquiries yet.') : undefined}
          />
        ) : (
          <List>
            {rows.map((r) => (
              <Row
                key={r.id}
                href={`/enquiries/${r.id}`}
                leading={<Avatar name={fullName(r)} highlight={r.status === 'new'} />}
                title={fullName(r)}
                subtitle={[areaList(r.areas), r.phone || r.email].filter(Boolean).join(', ')}
                right={
                  <span className="flex items-center gap-3">
                    {r.red_flags.length > 0 && <Tag tone="red">Screening flag</Tag>}
                    <span className="text-[13px] text-zinc-500">{since(r.created_at)}</span>
                  </span>
                }
              />
            ))}
          </List>
        )}
      </div>
    </>
  )
}
