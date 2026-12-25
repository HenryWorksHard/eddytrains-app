import { getVerifiedUser } from '@/app/lib/auth-claims'
import { createClient } from '@/app/lib/supabase/server'
import { Image as ImageIcon } from 'lucide-react'
import DangerZone from '@/components/DangerZone'
import LogoUpload from '@/components/LogoUpload'
import TrainerVisibilityToggle from '@/components/TrainerVisibilityToggle'
import AdminHeader from '@/components/AdminHeader'
import { List, Row, Section, Stats, Tag } from '@/components/admin/ui'

export const dynamic = 'force-dynamic'

const ROLE: Record<string, string> = { super_admin: 'Admin', company_admin: 'Company admin' }

export default async function SettingsPage() {
  const supabase = await createClient()
  
  // Get current admin user
  const user = await getVerifiedUser(supabase)
  
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user?.id)
    .single()

  // Get organization - either owned by user OR user belongs to
  let organization = null
  let canEditLogo = false

  // First check if user owns an org (solo trainer or company admin)
  const { data: ownedOrg } = await supabase
    .from('organizations')
    .select('id, name, logo_url, organization_type, trainer_visibility')
    .eq('owner_id', user?.id)
    .single()

  if (ownedOrg) {
    organization = ownedOrg
    canEditLogo = true // Owner can always edit
  } else if (profile?.organization_id) {
    // Trainer under a company - get the company's org
    const { data: companyOrg } = await supabase
      .from('organizations')
      .select('id, name, logo_url, organization_type, trainer_visibility')
      .eq('id', profile.organization_id)
      .single()
    
    if (companyOrg) {
      organization = companyOrg
      canEditLogo = false // Trainers under company can't edit logo
    }
  }

  // Get some stats for the data section
  const [usersCount, programsCount, completionsCount] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact' }).eq('role', 'client'),
    supabase.from('programs').select('id', { count: 'exact' }),
    supabase.from('workout_completions').select('id', { count: 'exact' }),
  ])

  return (
    <div className="max-w-4xl">
      <AdminHeader title="Settings" />

      <div>
        <Section title="You" className="mt-1">
          <List>
            <Row title={profile?.full_name || 'No name set'} subtitle={profile?.email || user?.email} right={<Tag tone="yellow">{ROLE[profile?.role ?? ''] ?? 'Trainer'}</Tag>} />
            <Row title="Change password" subtitle="Signs you out on your other devices" href="/update-password" />
          </List>
        </Section>

        <Section title="So far">
          <Stats
            items={[
              { value: usersCount.count || 0, label: 'Clients' },
              { value: programsCount.count || 0, label: 'Programs' },
              { value: completionsCount.count || 0, label: 'Workouts done' },
            ]}
          />
        </Section>

        {/* Branding - Logo Upload or Display */}
        {organization && (profile?.role === 'trainer' || profile?.role === 'company_admin') && (
          <Section title="Your logo">
            <div className="rounded-3xl bg-white/[0.075] p-5">
            
            {canEditLogo ? (
              <LogoUpload 
                organizationId={organization.id} 
                currentLogoUrl={organization.logo_url} 
              />
            ) : (
              /* Read-only logo display for trainers under a company */
              <div className="flex items-start gap-6">
                <div className="w-24 h-24 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden">
                  {organization.logo_url ? (
                    <img
                      src={organization.logo_url}
                      alt="Organization logo"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-8 h-8 text-zinc-600" />
                  )}
                </div>
                <div className="flex-1">
                  <p className="text-white font-medium">{organization.name}</p>
                  <p className="text-sm text-zinc-500 mt-1">
                    Logo is managed by your organization admin
                  </p>
                </div>
              </div>
            )}
            </div>
          </Section>
        )}

        {/* Company Settings - Only for company admins */}
        {organization?.organization_type === 'company' && profile?.role === 'company_admin' && (
          <Section title="Your company">
            <div className="rounded-3xl bg-white/[0.075] p-5">
            
            <TrainerVisibilityToggle 
              organizationId={organization.id}
              currentVisibility={organization.trainer_visibility || 'team'}
            />
            </div>
          </Section>
        )}

        {/* Not connected to anything yet: always on, nothing to save. */}
        <Section title="Notifications">
          <List>
            {[
              ['Missed workouts', 'When a client misses a workout they had planned'],
              ['New records', 'When a client lifts a personal best'],
              ['Streaks', 'When a client reaches a streak milestone'],
            ].map(([title, detail]) => (
              <div key={title} className="flex items-center gap-4 px-5 py-4">
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-medium text-white">{title}</p>
                  <p className="text-[13px] text-zinc-400 mt-0.5">{detail}</p>
                </div>
                <span className="relative w-[50px] h-[30px] shrink-0 rounded-full bg-yellow-400" aria-hidden="true">
                  <span className="absolute top-[3px] right-[3px] w-6 h-6 rounded-full bg-white" />
                </span>
              </div>
            ))}
          </List>
        </Section>

        <div className="mt-7">
          <DangerZone />
        </div>
      </div>
    </div>
  )
}
