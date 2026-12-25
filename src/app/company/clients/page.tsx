'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect } from 'react'
import { createClient } from '@/app/lib/supabase/client'
import { Users } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import { Avatar, Empty, List, Pills, Row, SearchField, Tag } from '@/components/admin/ui'
import AppLoading from '@/components/AppLoading'

interface Client {
  id: string
  email: string
  full_name: string | null
  status: string
  created_at: string
  trainer_id: string | null
  trainer_name: string | null
  trainer_email: string | null
}

export default function CompanyClientsPage() {
  const supabase = createClient()
  const [clients, setClients] = useState<Client[]>([])
  const [trainers, setTrainers] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterTrainer, setFilterTrainer] = useState<string>('all')

  useEffect(() => {
    fetchClientsAndTrainers()
  }, [])

  async function fetchClientsAndTrainers() {
    const user = await getVerifiedUser(supabase)
    if (!user) return

    // Get user's company
    const { data: profile } = await supabase
      .from('profiles')
      .select('company_id')
      .eq('id', user.id)
      .single()

    if (!profile?.company_id) {
      setLoading(false)
      return
    }

    // Get all trainers in this company
    const { data: trainersData } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .eq('company_id', profile.company_id)
      .eq('role', 'trainer')

    if (trainersData) {
      setTrainers(trainersData.map(t => ({
        id: t.id,
        name: t.full_name || t.email
      })))

      // Get ALL clients in this company (visible to all trainers)
      const { data: clientsData } = await supabase
        .from('profiles')
        .select('id, email, full_name, status, created_at, trainer_id')
        .eq('company_id', profile.company_id)
        .eq('role', 'client')
        .order('created_at', { ascending: false })

      if (clientsData) {
        const clientsWithTrainers = clientsData.map(client => {
          const trainer = trainersData.find(t => t.id === client.trainer_id)
          return {
            ...client,
            trainer_name: trainer?.full_name || null,
            trainer_email: trainer?.email || null,
          }
        })
        setClients(clientsWithTrainers)
      }
    }

    setLoading(false)
  }

  const filteredClients = clients.filter((client) => {
    const matchesSearch = !search || 
      client.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      client.email.toLowerCase().includes(search.toLowerCase())
    
    const matchesTrainer = filterTrainer === 'all' || client.trainer_id === filterTrainer

    return matchesSearch && matchesTrainer
  })

  if (loading) {
    return <AppLoading />
  }

  return (
    <>
      <AdminHeader title="Clients" subtitle={`${clients.length} across ${trainers.length} ${trainers.length === 1 ? 'trainer' : 'trainers'}, ${clients.filter((c) => c.status === 'active').length} active`} />
      <div className="space-y-4">
        <SearchField value={search} onChange={setSearch} placeholder="Search clients" />
        <Pills options={[{ value: 'all', label: 'Everyone' }, ...trainers.map((t) => ({ value: t.id, label: t.name }))]} value={filterTrainer} onChange={setFilterTrainer} />
        {filteredClients.length === 0 ? (
          <Empty icon={<Users className="w-7 h-7" />} title="Nobody here" detail="Clients show up here when a trainer adds them." />
        ) : (
          <List>
            {filteredClients.map((client) => (
              <Row
                key={client.id}
                href={`/users/${client.id}`}
                leading={<Avatar name={client.full_name || client.email} />}
                title={client.full_name || client.email}
                subtitle={client.trainer_name || client.trainer_email || 'No trainer yet'}
                right={client.status === 'active' ? undefined : <Tag tone={client.status === 'pending' ? 'yellow' : 'plain'}>{client.status === 'pending' ? 'Not joined yet' : client.status || 'Unknown'}</Tag>}
              />
            ))}
          </List>
        )}
      </div>
    </>
  )
}
