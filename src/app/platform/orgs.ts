import { createClient } from '@/app/lib/supabase/client'
import { apiFetch } from '@/app/lib/api'

// Trainers and companies, as the super admin sees them: every organisation
// with its owner and client count, plus the trainers inside companies. Shared
// by the platform home, Trainers and Companies.

export type Org = {
  id: string
  name: string
  slug: string
  owner_id: string | null
  subscription_tier: string
  subscription_status: string
  created_at: string
  custom_monthly_price?: number | null
  stripe_subscription_id?: string | null
  organization_type?: string
  max_trainers?: number | null
  owner: { email: string | null; full_name: string | null } | null
  clientCount: number
}

export type Trainer = {
  id: string
  email: string | null
  full_name: string | null
  company_id: string | null
  organization_id: string | null
  created_at: string
  clientCount: number
}

export type Platform = { solo: Org[]; companies: Org[]; trainers: Trainer[]; clients: number; mrr: number }

export const TIERS = [
  { value: 'starter', label: 'Starter', price: 39, clients: 10 },
  { value: 'pro', label: 'Pro', price: 79, clients: 30 },
  { value: 'studio', label: 'Studio', price: 149, clients: 75 },
  { value: 'gym', label: 'Gym', price: 299, clients: -1 },
]

export const priceOf = (o: Org) => o.custom_monthly_price ?? TIERS.find((t) => t.value === o.subscription_tier)?.price ?? 0

export async function loadPlatform(): Promise<Platform> {
  const supabase = createClient()
  const [orgs, people] = await Promise.all([
    supabase.from('organizations').select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('id, email, full_name, role, company_id, organization_id, trainer_id, created_at').order('created_at', { ascending: false }).limit(5000),
  ])
  if (orgs.error || people.error) throw new Error('Could not load the platform. Pull down to try again.')

  const profiles = people.data ?? []
  const clients = profiles.filter((p) => p.role === 'client')
  const all: Org[] = (orgs.data ?? []).map((o) => {
    const owner = profiles.find((p) => p.id === o.owner_id)
    return { ...o, owner: owner ? { email: owner.email, full_name: owner.full_name } : null, clientCount: clients.filter((c) => c.organization_id === o.id).length }
  })
  const solo = all.filter((o) => o.organization_type !== 'company')
  const companies = all.filter((o) => o.organization_type === 'company')
  return {
    solo,
    companies,
    trainers: profiles
      .filter((p) => p.role === 'trainer')
      .map((p) => ({ id: p.id, email: p.email, full_name: p.full_name, company_id: p.company_id, organization_id: p.organization_id, created_at: p.created_at, clientCount: clients.filter((c) => c.trainer_id === p.id).length })),
    clients: clients.length,
    mrr:
      solo.filter((o) => o.subscription_status === 'active').reduce((sum, o) => sum + priceOf(o), 0) +
      companies.reduce((sum, o) => sum + (o.custom_monthly_price || 0), 0),
  }
}

async function send(url: string, method: string, body?: unknown): Promise<void> {
  const res = await apiFetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new Error(data?.error || 'That did not work. Try again.')
  }
}

/** Opens the coach side as that organisation, until "Stop viewing" is pressed. */
export async function viewAs(orgId: string) {
  await send('/api/impersonate', 'POST', { orgId })
  // A full load, so nothing from the super admin's own view is left behind.
  window.location.assign('/dashboard')
}

export const removeTrainer = (id: string) => send(`/api/trainers/${id}`, 'DELETE')
export const removeCompany = (id: string) => send(`/api/companies/${id}`, 'DELETE')
export const addTrainer = (form: Record<string, string>) => send('/api/trainers', 'POST', form)
export const addCompany = (form: Record<string, string>) => send('/api/companies', 'POST', form)
export const saveCompany = (id: string, form: Record<string, string>) => send('/api/companies', 'PATCH', { id, ...form })

export async function savePlan(id: string, plan: { tier: string; status: string; price: string }) {
  const { error } = await createClient()
    .from('organizations')
    .update({
      custom_monthly_price: plan.price === '' ? null : parseInt(plan.price, 10),
      subscription_tier: plan.tier,
      subscription_status: plan.status,
      client_limit: TIERS.find((t) => t.value === plan.tier)?.clients ?? 10,
    })
    .eq('id', id)
  if (error) throw new Error('The plan did not save. Try again.')
}

export const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
