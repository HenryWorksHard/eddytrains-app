import { createClient } from '@/app/lib/supabase/server'
import { getEffectiveOrgId } from '@/app/lib/org-context'
import Link from 'next/link'
import { Activity, Calendar, CircleCheck, Dumbbell, UserPlus, Users } from 'lucide-react'
import { getVerifiedUser } from '@/app/lib/auth-claims'
import OnboardingBanner from '@/components/OnboardingBanner'
import TrialExpiryBanner from '@/components/TrialExpiryBanner'
import AdminShell from '@/components/AdminShell'
import { Avatar, CalmCard, Empty, HeroButton, HeroCard, HomeGreeting, List, PILL, Row, Section, Tile } from '@/components/admin/ui'
import NativeAppHidden from '@/components/NativeAppHidden'

// Force dynamic rendering - no caching
export const dynamic = 'force-dynamic'

async function getOrgInfo() {
  const supabase = await createClient()
  
  const orgId = await getEffectiveOrgId()
  if (!orgId) return null

  const { data: org } = await supabase
    .from('organizations')
    .select('name, subscription_tier, subscription_status, trial_ends_at, logo_url')
    .eq('id', orgId)
    .single()

  if (!org) return null

  let trialDaysRemaining = 0
  if (org.subscription_status === 'trialing' && org.trial_ends_at) {
    const trialEnd = new Date(org.trial_ends_at)
    const now = new Date()
    trialDaysRemaining = Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
  }

  return {
    name: org.name,
    tier: org.subscription_tier,
    status: org.subscription_status,
    trialDaysRemaining,
    hasLogo: !!org.logo_url,
    organizationId: orgId,
  }
}

async function getOnboardingStatus(organizationId: string) {
  const supabase = await createClient()
  
  const { count: programCount } = await supabase
    .from('programs')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', organizationId)
  
  const { count: clientCount } = await supabase
    .from('profiles')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', organizationId)
    .eq('role', 'client')
  
  return {
    hasProgram: (programCount || 0) > 0,
    hasClient: (clientCount || 0) > 0,
  }
}

interface UserWithActivity {
  id: string
  email: string
  full_name: string | null
  is_active: boolean
  lastWorkout?: string
  completionRate?: number
  missedDays?: number
}

async function getStats(orgId: string | null) {
  if (!orgId) return { totalUsers: 0, totalPrograms: 0, activeToday: 0, weeklyCompletions: 0 }

  const supabase = await createClient()

  // Active clients + programs. The old code also queried a `schedules`
  // table that doesn't exist — removed.
  const [usersResult, programsResult, orgClientsResult] = await Promise.all([
    supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'client')
      .eq('organization_id', orgId)
      .eq('is_active', true),
    supabase
      .from('programs')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId),
    supabase
      .from('profiles')
      .select('id')
      .eq('organization_id', orgId)
      .eq('role', 'client')
      .eq('is_active', true),
  ])

  const clientIds = orgClientsResult.data?.map((c) => c.id) || []

  // "Active Today" = distinct clients who actually worked out today
  // (using completed_at, not scheduled_date, so catch-up workouts
  // on scheduled days in the past still count the user as active today).
  const todayStart = new Date()
  todayStart.setUTCHours(0, 0, 0, 0)
  const todayEnd = new Date(todayStart)
  todayEnd.setUTCDate(todayEnd.getUTCDate() + 1)

  let uniqueActiveToday = 0
  if (clientIds.length > 0) {
    const { data: activeToday } = await supabase
      .from('workout_completions')
      .select('client_id')
      .gte('completed_at', todayStart.toISOString())
      .lt('completed_at', todayEnd.toISOString())
      .in('client_id', clientIds)

    uniqueActiveToday = new Set(activeToday?.map((a) => a.client_id) || []).size
  }

  // "Weekly Completions" = completions physically logged in the last 7 days.
  // Matches how a trainer thinks about "how much work got done this week".
  const weekAgo = new Date(todayStart)
  weekAgo.setUTCDate(weekAgo.getUTCDate() - 7)

  let completionCount = 0
  if (clientIds.length > 0) {
    const { count } = await supabase
      .from('workout_completions')
      .select('*', { count: 'exact', head: true })
      .gte('completed_at', weekAgo.toISOString())
      .in('client_id', clientIds)

    completionCount = count || 0
  }

  return {
    totalUsers: usersResult.count || 0,
    totalPrograms: programsResult.count || 0,
    activeToday: uniqueActiveToday,
    weeklyCompletions: completionCount,
  }
}

async function getRecentUsers(orgId: string | null) {
  if (!orgId) return []
  
  const supabase = await createClient()
  const { data } = await supabase
    .from('profiles')
    .select('id, email, full_name, created_at, is_active')
    .eq('role', 'client')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(5)
  
  return data || []
}

async function getUsersNeedingAttention(orgId: string | null) {
  if (!orgId) return []

  const supabase = await createClient()

  const { data: users } = await supabase
    .from('profiles')
    .select('id, email, full_name, is_active')
    .eq('role', 'client')
    .eq('organization_id', orgId)
    .eq('is_active', true)

  if (!users || users.length === 0) return []

  const userIds = users.map((u) => u.id)

  const twoWeeksAgo = new Date()
  twoWeeksAgo.setUTCHours(0, 0, 0, 0)
  twoWeeksAgo.setUTCDate(twoWeeksAgo.getUTCDate() - 14)

  // Use completed_at (when the client actually logged the work) rather
  // than scheduled_date (which represents the calendar day the workout
  // was assigned to). A client who caught up a missed session yesterday
  // is NOT inactive, even if the workout's scheduled_date is 2 weeks ago.
  const { data: recentCompletions } = await supabase
    .from('workout_completions')
    .select('client_id, completed_at')
    .in('client_id', userIds)
    .gte('completed_at', twoWeeksAgo.toISOString())
    .order('completed_at', { ascending: false })

  const lastWorkoutMap = new Map<string, string>()
  recentCompletions?.forEach((c) => {
    if (!c.completed_at) return
    if (!lastWorkoutMap.has(c.client_id)) {
      lastWorkoutMap.set(c.client_id, c.completed_at)
    }
  })

  const today = new Date()
  const usersNeedingAttention: UserWithActivity[] = []

  users.forEach((user) => {
    const lastWorkout = lastWorkoutMap.get(user.id)
    if (!lastWorkout) {
      usersNeedingAttention.push({
        ...user,
        missedDays: 14,
        lastWorkout: undefined,
      })
    } else {
      const lastDate = new Date(lastWorkout)
      const daysSince = Math.floor((today.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24))
      if (daysSince >= 5) {
        usersNeedingAttention.push({
          ...user,
          missedDays: daysSince,
          lastWorkout: lastWorkout.split('T')[0],
        })
      }
    }
  })

  return usersNeedingAttention.sort((a, b) => (b.missedDays || 0) - (a.missedDays || 0)).slice(0, 5)
}

async function getTopPerformers(orgId: string | null) {
  if (!orgId) return []

  const supabase = await createClient()

  const { data: orgClients } = await supabase
    .from('profiles')
    .select('id')
    .eq('organization_id', orgId)
    .eq('role', 'client')
    .eq('is_active', true)

  const clientIds = orgClients?.map((c) => c.id) || []
  if (clientIds.length === 0) return []

  const weekAgo = new Date()
  weekAgo.setUTCHours(0, 0, 0, 0)
  weekAgo.setUTCDate(weekAgo.getUTCDate() - 7)

  // Rank by work actually done in the last 7 days (completed_at), so
  // catch-up sessions from earlier weeks count toward THIS week's effort.
  const { data: completions } = await supabase
    .from('workout_completions')
    .select('client_id')
    .gte('completed_at', weekAgo.toISOString())
    .in('client_id', clientIds)

  const counts = new Map<string, number>()
  completions?.forEach(c => {
    counts.set(c.client_id, (counts.get(c.client_id) || 0) + 1)
  })

  const topUserIds = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => id)

  if (topUserIds.length === 0) return []

  const { data: users } = await supabase
    .from('profiles')
    .select('id, email, full_name')
    .in('id', topUserIds)

  return topUserIds.map(id => {
    const user = users?.find(u => u.id === id)
    return {
      id,
      email: user?.email || '',
      full_name: user?.full_name || null,
      completions: counts.get(id) || 0
    }
  })
}

async function getFirstName(): Promise<string | null> {
  const supabase = await createClient()
  const user = await getVerifiedUser(supabase)
  if (!user) return null
  const { data } = await supabase.from('profiles').select('full_name').eq('id', user.id).single()
  return data?.full_name?.trim().split(/\s+/)[0] || null
}

const nameOf = (u: { full_name: string | null; email: string }) => u.full_name || u.email.split('@')[0]

/** A line of account news above the hero: trial, or a cancelled subscription. */
function Notice({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-3xl bg-white/[0.075] p-4 pl-5 mb-3 flex items-center justify-between gap-3">
      <p className="text-[15px] text-zinc-300">{children}</p>
      {action && <NativeAppHidden>{action}</NativeAppHidden>}
    </div>
  )
}

export default async function AdminDashboard({
  searchParams,
}: {
  searchParams: { welcome?: string }
}) {
  const isWelcome = searchParams.welcome === 'true'
  
  const orgInfo = await getOrgInfo()
  const orgId = orgInfo?.organizationId || null
  
  const [stats, recentUsers, usersNeedingAttention, topPerformers, firstName] = await Promise.all([
    getStats(orgId),
    getRecentUsers(orgId),
    getUsersNeedingAttention(orgId),
    getTopPerformers(orgId),
    getFirstName(),
  ])
  
  const onboarding = orgId 
    ? await getOnboardingStatus(orgId)
    : { hasProgram: false, hasClient: false }
  
  const onboardingComplete = orgInfo?.hasLogo && onboarding.hasProgram && onboarding.hasClient
  const showChecklist = orgInfo?.status === 'trialing' && !onboardingComplete
  const showSetupComplete = orgInfo?.status === 'trialing' && onboardingComplete

  const checklistItems = [
    { 
      label: 'Add your logo & customize branding', 
      href: '/organisation', 
      complete: orgInfo?.hasLogo || false 
    },
    { 
      label: 'Create your first program', 
      href: '/programs/new', 
      complete: onboarding.hasProgram 
    },
    { 
      label: 'Invite your first client', 
      href: '/users/new', 
      complete: onboarding.hasClient 
    },
  ]

  // The hero is the one thing to do next, like the client's workout of the day.
  const next = usersNeedingAttention[0]
  const others = usersNeedingAttention.length - 1

  return (
    <AdminShell>
      <HomeGreeting name={firstName} />

      <div className="mt-5">
        {orgInfo?.status === 'canceled' && (
          <Notice action={<Link href="/billing" className={PILL}>Resubscribe</Link>}>
            <span className="font-semibold text-red-300">Subscription cancelled.</span> Resubscribe to get full access back.
          </Notice>
        )}
        {orgInfo?.status === 'trialing' && orgInfo.trialDaysRemaining <= 3 && (
          <div className="mb-3">
            <TrialExpiryBanner daysRemaining={orgInfo.trialDaysRemaining} />
          </div>
        )}
        {(isWelcome || showChecklist || showSetupComplete) && orgInfo && (
          <div className="mb-3">
            <OnboardingBanner
              checklistItems={checklistItems}
              trialDaysRemaining={orgInfo.trialDaysRemaining}
              isWelcome={isWelcome}
              hasClient={onboarding.hasClient}
              hasProgram={onboarding.hasProgram}
            />
          </div>
        )}
        {orgInfo?.status === 'trialing' && !showChecklist && !showSetupComplete && !isWelcome && (
          <Notice action={<Link href="/billing" className={PILL}>Choose plan</Link>}>
            <span className="font-semibold text-white">{orgInfo.trialDaysRemaining} days</span> left on your trial, with everything unlocked.
          </Notice>
        )}

        {stats.totalUsers === 0 ? (
          <HeroCard label="Get started" title="Add your first client" detail="They get an email to set a password, then see their program in the app.">
            <HeroButton href="/users/new" icon={<UserPlus className="w-[18px] h-[18px]" strokeWidth={2.4} />}>Add a client</HeroButton>
          </HeroCard>
        ) : next ? (
          <HeroCard
            label="Check in"
            title={nameOf(next)}
            detail={`${next.lastWorkout ? `${next.missedDays} days` : '14 days or more'} since the last session${others > 0 ? `, and ${others} more to check on` : ''}`}
          >
            <HeroButton href={`/users/${next.id}`}>Open client</HeroButton>
          </HeroCard>
        ) : (
          <CalmCard icon={<CircleCheck className="w-6 h-6" />} title="Everyone is on track" detail="Every client has trained in the last five days." />
        )}
      </div>

      <section className="mt-7 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile href="/users" title={String(stats.activeToday)} subtitle="trained today" icon={<Activity className="w-[22px] h-[22px]" />} />
        <Tile href="/users" title={String(stats.weeklyCompletions)} subtitle="sessions this week" icon={<CircleCheck className="w-[22px] h-[22px]" />} />
        <Tile href="/users" title={String(stats.totalUsers)} subtitle={stats.totalUsers === 1 ? 'client' : 'clients'} icon={<Users className="w-[22px] h-[22px]" />} />
        <Tile href="/programs" title={String(stats.totalPrograms)} subtitle={stats.totalPrograms === 1 ? 'program' : 'programs'} icon={<Dumbbell className="w-[22px] h-[22px]" />} />
      </section>

      <div className="grid lg:grid-cols-2 lg:gap-x-6">
        {others > 0 && (
          <Section title="Check in with" right={`${usersNeedingAttention.length}`}>
            <List>
              {usersNeedingAttention.map((u) => (
                <Row key={u.id} href={`/users/${u.id}`} leading={<Avatar name={nameOf(u)} />} title={nameOf(u)} subtitle={u.email} right={u.lastWorkout ? `${u.missedDays} days` : '14+ days'} />
              ))}
            </List>
          </Section>
        )}
        {topPerformers.length > 0 && (
          <Section title="Most sessions this week">
            <List>
              {topPerformers.map((u, i) => (
                <Row key={u.id} href={`/users/${u.id}`} leading={<Avatar name={nameOf(u)} highlight={i === 0} />} title={nameOf(u)} subtitle={u.email} right={`${u.completions} ${u.completions === 1 ? 'session' : 'sessions'}`} />
              ))}
            </List>
          </Section>
        )}
        <Section title="Newest clients" right={<Link href="/users" className="text-yellow-400">See all</Link>}>
          {recentUsers.length > 0 ? (
            <List>
              {recentUsers.map((u) => (
                <Row
                  key={u.id}
                  href={`/users/${u.id}`}
                  leading={<Avatar name={nameOf(u)} />}
                  title={nameOf(u)}
                  subtitle={u.is_active ? u.email : `${u.email}, inactive`}
                  right={new Date(u.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Adelaide' })}
                />
              ))}
            </List>
          ) : (
            <Empty icon={<Users className="w-7 h-7" />} title="No clients yet" detail="They show up here as you add them." />
          )}
        </Section>
      </div>

      <section className="mt-7 grid grid-cols-2 lg:grid-cols-3 gap-3">
        <Tile href="/users/new" title="Add a client" subtitle="Send their invite" icon={<UserPlus className="w-[22px] h-[22px]" />} />
        <Tile href="/programs/new" title="New program" subtitle="Build it from scratch" icon={<Dumbbell className="w-[22px] h-[22px]" />} />
        <Tile href="/schedules" title="Schedules" subtitle="Who trains when" icon={<Calendar className="w-[22px] h-[22px]" />} />
      </section>
    </AdminShell>
  )
}
