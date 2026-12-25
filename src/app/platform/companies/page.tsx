'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Building2, Plus } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { Avatar, Empty, List, PILL, Row } from '@/components/admin/ui'
import { loadPlatform, removeCompany } from '../orgs'
import { AddCompanySheet, CompanySheet } from '../OrgSheets'

/** Gyms and studios with several trainers and their own price. */
export default function CompaniesPage() {
  const { data, error, mutate } = useSWR('admin:platform', loadPlatform)
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  if (error) return <Empty icon={<Building2 className="w-7 h-7" />} title="Companies did not load" detail={error.message} />
  if (!data) return <AppLoading />

  const trainersOf = (id: string) => data.trainers.filter((t) => t.company_id === id).map((t) => ({ id: t.id, name: t.full_name || t.email || 'No name', clientCount: t.clientCount }))
  const open = data.companies.find((o) => o.id === openId)

  return (
    <>
      <AdminHeader
        title="Companies"
        subtitle="Gyms and studios with their own price"
        action={<button type="button" className={PILL} onClick={() => setAdding(true)}><Plus className="w-4 h-4" />Add company</button>}
      />
      {data.companies.length === 0 ? (
        <Empty icon={<Building2 className="w-7 h-7" />} title="No companies yet" detail="Add a gym or studio that has more than one trainer." />
      ) : (
        <List>
          {data.companies.map((o) => {
            const n = trainersOf(o.id).length
            return (
              <Row
                key={o.id}
                onClick={() => setOpenId(o.id)}
                leading={<Avatar name={o.name} />}
                title={o.name}
                subtitle={`${n} ${n === 1 ? 'trainer' : 'trainers'}, ${o.clientCount} ${o.clientCount === 1 ? 'client' : 'clients'}`}
                right={o.custom_monthly_price ? `$${o.custom_monthly_price} a month` : undefined}
              />
            )
          })}
        </List>
      )}

      <AddCompanySheet open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); void mutate() }} />
      {open && <CompanySheet key={open.id} org={open} trainers={trainersOf(open.id)} remove={removeCompany} onClose={() => setOpenId(null)} onDone={() => { setOpenId(null); void mutate() }} />}
    </>
  )
}
