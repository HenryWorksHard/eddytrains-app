'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect } from 'react'
import { createClient } from '@/app/lib/supabase/client'
import { Plus, Trash2, UserCheck } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import { Avatar, BUTTON, Empty, Field, INPUT, List, PILL, Row, Sheet } from '@/components/admin/ui'
import AppLoading from '@/components/AppLoading'

interface Trainer {
  id: string
  email: string
  full_name: string | null
  created_at: string
  client_count?: number
}

export default function CompanyTrainersPage() {
  const supabase = createClient()
  const [trainers, setTrainers] = useState<Trainer[]>([])
  const [companyId, setCompanyId] = useState<string | null>(null)
  const [maxTrainers, setMaxTrainers] = useState(5)
  const [loading, setLoading] = useState(true)
  const [showAddModal, setShowAddModal] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newTrainer, setNewTrainer] = useState({
    email: '',
    password: '',
    fullName: '',
  })
  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    fetchCompanyAndTrainers()
  }, [])

  async function fetchCompanyAndTrainers() {
    const user = await getVerifiedUser(supabase)
    if (!user) return

    // Get user's company
    const { data: profile } = await supabase
      .from('profiles')
      .select('company_id, organization_id')
      .eq('id', user.id)
      .single()

    const compId = profile?.company_id || profile?.organization_id
    if (!compId) {
      setLoading(false)
      return
    }

    setCompanyId(compId)

    // Get company details
    const { data: company } = await supabase
      .from('organizations')
      .select('max_trainers')
      .eq('id', compId)
      .single()

    if (company) setMaxTrainers(company.max_trainers || 5)

    // Get trainers in this company
    const { data: trainersData } = await supabase
      .from('profiles')
      .select('id, email, full_name, created_at')
      .eq('company_id', compId)
      .eq('role', 'trainer')
      .order('created_at', { ascending: false })

    if (trainersData) {
      const trainersWithClients = await Promise.all(
        trainersData.map(async (trainer) => {
          const { count } = await supabase
            .from('profiles')
            .select('*', { count: 'exact', head: true })
            .eq('trainer_id', trainer.id)
            .eq('role', 'client')

          return { ...trainer, client_count: count || 0 }
        })
      )
      setTrainers(trainersWithClients)
    }

    setLoading(false)
  }

  async function addTrainer() {
    if (!newTrainer.email || !newTrainer.password) return
    
    if (trainers.length >= maxTrainers) {
      alert(`You've reached your trainer limit (${maxTrainers}). Contact support to upgrade.`)
      return
    }

    setAdding(true)

    try {
      const response = await fetch('/api/company/trainers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newTrainer),
      })

      const data = await response.json()

      if (!response.ok) {
        alert(data.error || 'Failed to add trainer')
        return
      }

      setShowAddModal(false)
      setNewTrainer({ email: '', password: '', fullName: '' })
      fetchCompanyAndTrainers()
      alert(`Trainer created! They can login with:\nEmail: ${newTrainer.email}\nPassword: ${newTrainer.password}`)
    } catch (error) {
      console.error('Error adding trainer:', error)
      alert('Failed to add trainer')
    } finally {
      setAdding(false)
    }
  }

  async function removeTrainer(trainerId: string) {
    const trainer = trainers.find(t => t.id === trainerId)
    if (!trainer) return

    const confirmText = `Remove ${trainer.full_name || trainer.email}?\n\nThis will delete their account and reassign their ${trainer.client_count || 0} clients.`
    if (!confirm(confirmText)) return

    setDeletingId(trainerId)

    try {
      const response = await fetch(`/api/company/trainers?id=${trainerId}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const data = await response.json()
        alert(data.error || 'Failed to remove trainer')
        return
      }

      fetchCompanyAndTrainers()
    } catch (error) {
      console.error('Error removing trainer:', error)
      alert('Failed to remove trainer')
    } finally {
      setDeletingId(null)
    }
  }

  if (loading) {
    return <AppLoading />
  }

  return (
    <>
      <AdminHeader
        title="Trainers"
        subtitle={`${trainers.length} of ${maxTrainers}`}
        action={
          <button type="button" onClick={() => setShowAddModal(true)} disabled={trainers.length >= maxTrainers} className={PILL}>
            <Plus className="w-4 h-4" />
            Add trainer
          </button>
        }
      />
      {trainers.length === 0 ? (
        <Empty icon={<UserCheck className="w-7 h-7" />} title="No trainers yet" detail="Add the first trainer in your company." />
      ) : (
        <List>
          {trainers.map((trainer) => (
            <Row
              key={trainer.id}
              leading={<Avatar name={trainer.full_name || trainer.email} />}
              title={trainer.full_name || trainer.email}
              subtitle={`${trainer.client_count ?? 0} ${trainer.client_count === 1 ? 'client' : 'clients'}, since ${new Date(trainer.created_at).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })}`}
              right={
                <button type="button" onClick={() => removeTrainer(trainer.id)} disabled={deletingId === trainer.id} aria-label={`Remove ${trainer.full_name || trainer.email}`} className="w-10 h-10 rounded-full flex items-center justify-center text-red-300 active:bg-red-500/15 disabled:opacity-50">
                  <Trash2 className="w-4 h-4" />
                </button>
              }
            />
          ))}
        </List>
      )}

      <Sheet open={showAddModal} onClose={() => setShowAddModal(false)} title="Add a trainer">
        <div className="space-y-4">
          <Field label="Full name">
            <input type="text" value={newTrainer.fullName} onChange={(e) => setNewTrainer({ ...newTrainer, fullName: e.target.value })} className={INPUT} placeholder="John Smith" />
          </Field>
          <Field label="Email">
            <input type="email" value={newTrainer.email} onChange={(e) => setNewTrainer({ ...newTrainer, email: e.target.value })} className={INPUT} placeholder="trainer@example.com" />
          </Field>
          <Field label="Password" hint="6 characters or more. Share it with the trainer.">
            <input type="password" autoComplete="new-password" minLength={6} value={newTrainer.password} onChange={(e) => setNewTrainer({ ...newTrainer, password: e.target.value })} className={INPUT} />
          </Field>
          <button type="button" onClick={addTrainer} disabled={adding || !newTrainer.email || newTrainer.password.length < 6} className={BUTTON}>{adding ? 'Adding' : 'Add trainer'}</button>
        </div>
      </Sheet>
    </>
  )
}
