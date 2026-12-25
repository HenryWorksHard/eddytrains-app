'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import { Building2, Calendar, CircleCheck, CreditCard, Users } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import AppLoading from '@/components/AppLoading'
import { Avatar, Empty, List, Row, Section, Tag, Tile } from '@/components/admin/ui'
import { apiFetch } from '@/app/lib/api'
import { STATUS } from '../../OrgSheets'

const ICON = 'w-[22px] h-[22px]'

interface Trainer {
  id: string
  email: string
  full_name: string | null
  role: string
  company_id: string | null
  organization_id: string | null
  created_at: string
}

interface Client {
  id: string
  email: string
  full_name: string | null
  is_active: boolean
  created_at: string
  status: string | null
  activeProgram?: string | null
}

interface OrgInfo {
  name: string
  subscription_tier: string | null
  subscription_status: string | null
  organization_type: string
}

export default function TrainerDetailPage() {
  const params = useParams()
  const trainerId = params.id as string
  const supabase = createClient()

  const [trainer, setTrainer] = useState<Trainer | null>(null)
  const [clients, setClients] = useState<Client[]>([])
  const [orgInfo, setOrgInfo] = useState<OrgInfo | null>(null)
  const [companyName, setCompanyName] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (trainerId) {
      fetchTrainerData()
    }
  }, [trainerId])

  async function fetchTrainerData() {
    setLoading(true)
    try {
      // Single admin-client call returns profile + email + org + company + clients
      const response = await apiFetch(`/api/trainers/${trainerId}`)
      if (!response.ok) {
        console.error('Trainer not found:', await response.text())
        setTrainer(null)
        return
      }
      const data = await response.json()

      setTrainer(data.trainer)
      setOrgInfo(
        data.organization
          ? {
              name: data.organization.name,
              subscription_tier: data.organization.subscription_tier,
              subscription_status: data.organization.subscription_status,
              organization_type: data.organization.organization_type,
            }
          : null
      )
      setCompanyName(data.companyName ?? null)

      const baseClients: Client[] = data.clients ?? []
      if (baseClients.length === 0) {
        setClients([])
        return
      }

      // Fetch active programs for each client (client-side is fine — RLS-friendly for super admin)
      const clientsWithPrograms = await Promise.all(
        baseClients.map(async (client) => {
          const { data: activeProgram } = await supabase
            .from('client_programs')
            .select('programs(name)')
            .eq('client_id', client.id)
            .eq('is_active', true)
            .limit(1)
            .single()

          const programData = activeProgram?.programs as unknown as { name: string } | null
          return {
            ...client,
            activeProgram: programData?.name || null,
          }
        })
      )

      setClients(clientsWithPrograms)
    } catch (error) {
      console.error('Error fetching trainer data:', error)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return <AppLoading />
  }

  if (!trainer) return <Empty icon={<Users className="w-7 h-7" />} title="Trainer not found" detail="They may have been removed." />

  const date = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
  const plan = companyName ?? `${orgInfo?.subscription_tier ? orgInfo.subscription_tier.charAt(0).toUpperCase() + orgInfo.subscription_tier.slice(1) : 'Own business'}`

  return (
    <>
      <AdminHeader title={trainer.full_name || 'No name'} subtitle={trainer.email} />
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile title={String(clients.length)} subtitle={clients.length === 1 ? 'client' : 'clients'} icon={<Users className={ICON} />} />
        <Tile title={plan} subtitle={companyName ? 'company' : 'plan'} icon={companyName ? <Building2 className={ICON} /> : <CreditCard className={ICON} />} />
        <Tile title={STATUS[orgInfo?.subscription_status ?? ''] ?? 'Not set'} subtitle="status" icon={<CircleCheck className={ICON} />} />
        <Tile title={date(trainer.created_at).replace(/^(\d)/, 'Since $1')} subtitle="on CMPD" icon={<Calendar className={ICON} />} />
      </section>
      <Section title="Clients">
        {clients.length === 0 ? (
          <Empty icon={<Users className="w-7 h-7" />} title="No clients yet" detail="They show up here once this trainer adds them." />
        ) : (
          <List>
            {clients.map((c) => (
              <Row
                key={c.id}
                href={`/users/${c.id}`}
                leading={<Avatar name={c.full_name || c.email} />}
                title={c.full_name || c.email}
                subtitle={c.activeProgram ?? 'No program right now'}
                right={
                  <span className="flex items-center gap-3">
                    <span className="hidden sm:inline text-[13px] text-zinc-500">{date(c.created_at)}</span>
                    {!c.is_active && <Tag tone="red">Inactive</Tag>}
                  </span>
                }
              />
            ))}
          </List>
        )}
      </Section>
    </>
  )
}
