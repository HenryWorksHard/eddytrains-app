'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Plus, UserCheck } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { Avatar, Empty, List, PILL, Pills, Row, SearchField, Tag } from '@/components/admin/ui'
import { TIERS, loadPlatform, priceOf, removeTrainer } from '../orgs'
import { AddTrainerSheet, STATUS, TrainerSheet } from '../OrgSheets'

/** Every trainer: the ones running their own business, and the ones inside a company. */
export default function TrainersPage() {
  const { data, error, mutate } = useSWR('admin:platform', loadPlatform)
  const [filter, setFilter] = useState<'all' | 'solo' | 'company'>('all')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  if (error) return <Empty icon={<UserCheck className="w-7 h-7" />} title="Trainers did not load" detail={error.message} />
  if (!data) return <AppLoading />

  const owners = new Set(data.solo.map((o) => o.owner_id))
  const inside = data.trainers.filter((t) => !owners.has(t.id))
  const orgName = (id: string | null) => [...data.companies, ...data.solo].find((o) => o.id === id)?.name ?? null
  const q = search.trim().toLowerCase()
  const hit = (...words: (string | null | undefined)[]) => !q || words.some((w) => w?.toLowerCase().includes(q))
  const solo = filter === 'company' ? [] : data.solo.filter((o) => hit(o.name, o.owner?.full_name, o.owner?.email))
  const company = filter === 'solo' ? [] : inside.filter((t) => hit(t.full_name, t.email, orgName(t.company_id ?? t.organization_id)))
  const open = data.solo.find((o) => o.id === openId)
  const clients = (n: number) => `${n} ${n === 1 ? 'client' : 'clients'}`

  return (
    <>
      <AdminHeader
        title="Trainers"
        subtitle={`${data.solo.length + inside.length} on CMPD`}
        action={<button type="button" className={PILL} onClick={() => setAdding(true)}><Plus className="w-4 h-4" />Add trainer</button>}
      />
      <div className="space-y-4">
        <SearchField value={search} onChange={setSearch} placeholder="Search trainers" />
        <Pills
          options={[
            { value: 'all', label: 'All', count: data.solo.length + inside.length },
            { value: 'solo', label: 'Own business', count: data.solo.length },
            { value: 'company', label: 'In a company', count: inside.length },
          ]}
          value={filter}
          onChange={setFilter}
        />
        {solo.length + company.length === 0 ? (
          <Empty icon={<UserCheck className="w-7 h-7" />} title="Nobody here" detail={q ? 'No trainer matches that.' : 'Trainers show up here once they join.'} />
        ) : (
          <List>
            {solo.map((o) => (
              <Row
                key={o.id}
                onClick={() => setOpenId(o.id)}
                leading={<Avatar name={o.owner?.full_name || o.name} />}
                title={o.owner?.full_name || o.name}
                subtitle={`${o.name}, ${clients(o.clientCount)}`}
                right={
                  <span className="flex items-center gap-3">
                    <span className="hidden sm:inline text-[13px] text-zinc-500">{TIERS.find((t) => t.value === o.subscription_tier)?.label ?? o.subscription_tier}, ${priceOf(o)} a month</span>
                    <Tag tone={o.subscription_status === 'active' ? 'yellow' : o.subscription_status === 'trialing' ? 'plain' : 'red'}>{STATUS[o.subscription_status] ?? o.subscription_status}</Tag>
                  </span>
                }
              />
            ))}
            {company.map((t) => (
              <Row
                key={t.id}
                href={`/platform/trainers/${t.id}`}
                leading={<Avatar name={t.full_name || t.email || '?'} />}
                title={t.full_name || t.email}
                subtitle={`${orgName(t.company_id ?? t.organization_id) ?? 'No company'}, ${clients(t.clientCount)}`}
              />
            ))}
          </List>
        )}
      </div>

      <AddTrainerSheet open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); void mutate() }} />
      {open && <TrainerSheet key={open.id} org={open} remove={removeTrainer} onClose={() => setOpenId(null)} onDone={() => { setOpenId(null); void mutate() }} />}
    </>
  )
}
