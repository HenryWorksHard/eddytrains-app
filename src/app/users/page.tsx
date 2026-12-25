'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Apple, Check, Copy, Dumbbell, Loader2, Mail, RefreshCw, UserPlus, Users } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import { Avatar, BUTTON, Empty, Field, INPUT, List, PILL, PILL_QUIET, Pills, Row, SELECT, SearchField, Sheet, Tag } from '@/components/admin/ui'
import { createClient } from '@/app/lib/supabase/client'
import { apiFetch } from '@/app/lib/api'
import AppLoading from '@/components/AppLoading'

interface User {
  id: string
  slug: string | null
  email: string
  full_name: string | null
  is_active: boolean
  created_at: string
  status: string | null
  password_changed: boolean | null
  access_paused: boolean | null
  client_type: string | null
  can_access_strength: boolean
  can_access_cardio: boolean
  can_access_hyrox: boolean
  can_access_hybrid: boolean
}

interface Program {
  id: string
  name: string
  category: string
  program_kind: string | null
}

interface NutritionPlan {
  id: string
  name: string
}

function ResendInviteButton({ userId }: { userId: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)

  const handleResend = async () => {
    setState('sending')
    setInviteLink(null)
    try {
      const res = await apiFetch(`/api/users/${userId}/resend-invite`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        setState('error')
        return
      }
      if (data.inviteSent) {
        setState('sent')
        setTimeout(() => setState('idle'), 2500)
      } else if (data.inviteLink) {
        // Email failed but we got a link — let trainer copy it
        setInviteLink(data.inviteLink)
        setState('error')
      } else {
        setState('error')
      }
    } catch {
      setState('error')
    }
  }

  const copyLink = async () => {
    if (!inviteLink) return
    await navigator.clipboard.writeText(inviteLink)
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 2000)
  }

  if (inviteLink) {
    return (
      <button
        onClick={copyLink}
        className="h-8 px-3 rounded-full inline-flex items-center gap-1.5 bg-white/10 text-[13px] text-zinc-200 whitespace-nowrap"
        title="The email failed. Copy the invite link instead"
      >
        {linkCopied ? <Check className="w-3 h-3 text-yellow-400" /> : <Copy className="w-3 h-3" />}
        {linkCopied ? 'Copied' : 'Copy link'}
      </button>
    )
  }

  return (
    <button
      onClick={handleResend}
      disabled={state === 'sending'}
      className={`h-8 px-3 rounded-full inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
        state === 'sent'
          ? 'bg-yellow-400/15 text-yellow-400'
          : state === 'error'
          ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20'
          : 'bg-white/10 text-zinc-200'
      }`}
      title="Resend invite email"
    >
      {state === 'sending' ? (
        <>
          <Loader2 className="w-3 h-3 animate-spin" />
          Sending
        </>
      ) : state === 'sent' ? (
        <>
          <Check className="w-3 h-3" />
          Sent
        </>
      ) : state === 'error' ? (
        <>
          <RefreshCw className="w-3 h-3" />
          Retry
        </>
      ) : (
        <>
          <Mail className="w-3 h-3" />
          Resend invite
        </>
      )}
    </button>
  )
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  // Audit fix (2026-08-23): the search box was decorative (no value/onChange).
  // Wire it to actually filter the roster by name or email.
  const [search, setSearch] = useState('')
  // Coached clients (Eddy invites and programs them personally) and program
  // members (bought a rehab program on the landing page) share one roster —
  // same org, same tooling — but they're different books of work, so they get
  // their own tab. See profiles.client_type.
  const [tab, setTab] = useState<'coached' | 'self_serve'>('coached')
  const supabase = createClient()
  
  // Bulk selection state
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set())
  const [showBulkModal, setShowBulkModal] = useState(false)
  const [bulkAction, setBulkAction] = useState<'program' | 'nutrition' | null>(null)
  const [programs, setPrograms] = useState<Program[]>([])
  const [nutritionPlans, setNutritionPlans] = useState<NutritionPlan[]>([])
  const [selectedProgram, setSelectedProgram] = useState<string | null>(null)
  const [selectedNutrition, setSelectedNutrition] = useState<string | null>(null)
  const [bulkAssigning, setBulkAssigning] = useState(false)
  const [bulkDuration, setBulkDuration] = useState(4)
  const [bulkError, setBulkError] = useState<string | null>(null)
  /** Picking several clients at once, to give them all a program or plan. */
  const [selecting, setSelecting] = useState(false)

  const toggleUserSelection = (userId: string) => {
    const newSelected = new Set(selectedUsers)
    if (newSelected.has(userId)) {
      newSelected.delete(userId)
    } else {
      newSelected.add(userId)
    }
    setSelectedUsers(newSelected)
  }

  // Rows in the active tab. client_type is null for anything created before
  // the column existed — treat that as coached, which is what it was.
  const tabUsers = users.filter(u =>
    tab === 'self_serve' ? u.client_type === 'self_serve' : u.client_type !== 'self_serve'
  )

  const coachedCount = users.filter(u => u.client_type !== 'self_serve').length
  const selfServeCount = users.length - coachedCount

  // Filter roster by the search box (name or email, case-insensitive).
  const filteredUsers = search.trim()
    ? tabUsers.filter(u => {
        const q = search.trim().toLowerCase()
        return (u.full_name?.toLowerCase().includes(q) ?? false) || u.email.toLowerCase().includes(q)
      })
    : tabUsers

  const toggleSelectAll = () => {
    if (selectedUsers.size === filteredUsers.length) {
      setSelectedUsers(new Set())
    } else {
      setSelectedUsers(new Set(filteredUsers.map(u => u.id)))
    }
  }

  const openBulkModal = async (action: 'program' | 'nutrition') => {
    setBulkAction(action)
    setShowBulkModal(true)

    // Audit fix (2026-08-23): scope programs + nutrition plans to the
    // caller's org. Previously any trainer saw programs/plans from every
    // org that RLS didn't block — cross-tenant leak, and assigning across
    // orgs is a foot-gun.
    const authUser = await getVerifiedUser(supabase)
    let orgId: string | null = null
    if (authUser) {
      const { data: me } = await supabase
        .from('profiles')
        .select('organization_id')
        .eq('id', authUser.id)
        .maybeSingle()
      orgId = me?.organization_id ?? null
    }

    if (action === 'program' && programs.length === 0) {
      const query = supabase.from('programs').select('id, name, category, program_kind').eq('is_active', true).order('name')
      if (orgId) query.eq('organization_id', orgId)
      const { data } = await query
      setPrograms(data || [])
    } else if (action === 'nutrition' && nutritionPlans.length === 0) {
      const query = supabase.from('nutrition_plans').select('id, name').order('name')
      if (orgId) query.eq('organization_id', orgId)
      const { data } = await query
      setNutritionPlans(data || [])
    }
  }

  const handleBulkAssign = async () => {
    if (selectedUsers.size === 0) return
    
    setBulkAssigning(true)
    setBulkError(null)
    try {
      const userIds = Array.from(selectedUsers)
      
      if (bulkAction === 'program' && selectedProgram) {
        // Assign program to all selected users
        const startDate = new Date()
        const endDate = new Date()
        endDate.setDate(endDate.getDate() + (bulkDuration * 7))
        
        const insertData = userIds.map(userId => ({
          client_id: userId,
          program_id: selectedProgram,
          start_date: startDate.toISOString().split('T')[0],
          end_date: endDate.toISOString().split('T')[0],
          duration_weeks: bulkDuration,
          is_active: true
        }))
        
        const { error } = await supabase.from('client_programs').insert(insertData)
        if (error) throw error

        // Fire-and-forget program-assigned email per client. Server resolves
        // program + trainer names from the IDs so we don't trust browser strings.
        for (const userId of userIds) {
          fetch('/api/admin/notify/program-assigned', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clientId: userId, programId: selectedProgram }),
          }).catch(() => {})
        }
      } else if (bulkAction === 'nutrition' && selectedNutrition) {
        // First delete existing nutrition assignments
        await supabase.from('client_nutrition').delete().in('client_id', userIds)
        
        // Assign nutrition to all selected users
        const insertData = userIds.map(userId => ({
          client_id: userId,
          plan_id: selectedNutrition
        }))
        
        const { error } = await supabase.from('client_nutrition').insert(insertData)
        if (error) throw error
      }
      
      setShowBulkModal(false)
      setSelecting(false)
      setSelectedUsers(new Set())
      setSelectedProgram(null)
      setSelectedNutrition(null)
    } catch (err) {
      console.error('Bulk assign failed:', err)
      setBulkError('That did not save. Try again.')
    } finally {
      setBulkAssigning(false)
    }
  }

  const fetchUsers = async () => {
    setLoading(true)
    try {
      const response = await apiFetch('/api/users')
      const data = await response.json()
      setUsers(data.users || [])
    } catch (error) {
      console.error('Failed to fetch users:', error)
      setUsers([])
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchUsers()
  }, [])

  // Initial load: show the GIF in the content area. Refresh clicks on an
  // already-populated list keep the existing rows on screen with just the
  // small refresh icon animating, to avoid a full-screen flash mid-session.
  if (loading && users.length === 0) {
    return <AppLoading />
  }

  const allPicked = filteredUsers.length > 0 && selectedUsers.size === filteredUsers.length
  const stopSelecting = () => {
    setSelecting(false)
    setSelectedUsers(new Set())
  }

  return (
    <>
      <AdminHeader
        title="Clients"
        subtitle={tab === 'self_serve' ? 'Bought a program on the website' : 'You coach and program these'}
        action={
          <Link href="/users/new" className={PILL}>
            <UserPlus className="w-4 h-4" />
            Add client
          </Link>
        }
      />

      <div className="space-y-4">
        <SearchField value={search} onChange={setSearch} placeholder="Search by name or email" />

        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <Pills
              options={[
                { value: 'coached', label: 'My clients', count: coachedCount },
                { value: 'self_serve', label: 'Program members', count: selfServeCount },
              ]}
              value={tab}
              onChange={(t) => {
                setTab(t)
                setSelectedUsers(new Set())
              }}
            />
          </div>
          <button type="button" onClick={fetchUsers} disabled={loading} aria-label="Refresh" className="w-9 h-9 shrink-0 rounded-full bg-white/[0.08] text-zinc-300 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {filteredUsers.length === 0 ? (
          search.trim() ? (
            <Empty icon={<Users className="w-7 h-7" />} title="No matches" detail={`Nobody here matches "${search.trim()}".`} />
          ) : tab === 'self_serve' ? (
            <Empty icon={<Users className="w-7 h-7" />} title="No program members yet" detail="People who buy a rehab program on the website land here by themselves." />
          ) : (
            <Empty icon={<UserPlus className="w-7 h-7" />} title="No clients yet" detail="Add your first client to get started.">
              <Link href="/users/new" className={PILL}>Add client</Link>
            </Empty>
          )
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 px-1 min-h-9">
              <p className="text-sm text-zinc-400">
                {selecting ? `${selectedUsers.size} selected` : `${filteredUsers.filter((u) => u.password_changed && !u.access_paused).length} active, ${filteredUsers.filter((u) => !u.password_changed).length} still to join`}
              </p>
              <div className="flex items-center gap-4 text-sm font-medium text-yellow-400">
                {selecting && <button type="button" onClick={toggleSelectAll} className="py-2">{allPicked ? 'Select none' : 'Select all'}</button>}
                <button type="button" onClick={() => (selecting ? stopSelecting() : setSelecting(true))} className="py-2">{selecting ? 'Done' : 'Select'}</button>
              </div>
            </div>

            <List>
              {filteredUsers.map((user) => {
                const name = user.full_name || user.email
                const picked = selectedUsers.has(user.id)
                const tag = user.access_paused ? <Tag tone="red">Paused</Tag> : user.password_changed ? null : <Tag tone="yellow">Not joined yet</Tag>
                if (selecting) {
                  return (
                    <button key={user.id} type="button" role="checkbox" aria-checked={picked} onClick={() => toggleUserSelection(user.id)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
                      <span className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center ${picked ? 'bg-yellow-400 text-black' : 'bg-white/10 text-transparent'}`}>
                        <Check className="w-5 h-5" strokeWidth={2.6} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium text-white truncate">{name}</span>
                        <span className="block text-[13px] text-zinc-400 truncate mt-0.5">{user.email}</span>
                      </span>
                      {tag}
                    </button>
                  )
                }
                return (
                  <div key={user.id} className="flex items-center">
                    <div className="flex-1 min-w-0">
                      <Row
                        href={`/users/${user.slug || user.id}`}
                        leading={<Avatar name={name} />}
                        title={name}
                        subtitle={user.email}
                        right={
                          <span className="flex items-center gap-3">
                            <span className="hidden lg:inline text-[13px] text-zinc-500">Joined {new Date(user.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                            {tag}
                          </span>
                        }
                      />
                    </div>
                    {!user.password_changed && (
                      <div className="shrink-0 pr-4">
                        <ResendInviteButton userId={user.id} />
                      </div>
                    )}
                  </div>
                )
              })}
            </List>
          </>
        )}
      </div>

      {/* What to do with the people picked, above the tab bar. */}
      {selecting && selectedUsers.size > 0 && (
        <div className="sticky bottom-28 z-30 mt-4 mx-auto max-w-md rounded-[28px] bg-[rgba(24,24,24,0.94)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] p-2 flex gap-2">
          <button type="button" onClick={() => openBulkModal('program')} className={`${PILL} flex-1 h-12`}>
            <Dumbbell className="w-4 h-4" />
            Give a program
          </button>
          <button type="button" onClick={() => openBulkModal('nutrition')} className={`${PILL_QUIET} flex-1 h-12`}>
            <Apple className="w-4 h-4" />
            Nutrition plan
          </button>
        </div>
      )}

      <Sheet open={showBulkModal} onClose={() => setShowBulkModal(false)} title={`${bulkAction === 'program' ? 'Give a program' : 'Give a nutrition plan'} to ${selectedUsers.size} ${selectedUsers.size === 1 ? 'client' : 'clients'}`}>
        <div className="space-y-4">
          {bulkAction === 'program' ? (
            <>
              <Field label="Program">
                <select value={selectedProgram || ''} onChange={(e) => setSelectedProgram(e.target.value || null)} className={SELECT}>
                  <option value="">Choose a program</option>
                  {/* The two libraries stay visually separate here too, so a
                      sellable rehab program is never picked by accident. */}
                  <optgroup label="Client programs">
                    {programs.filter(p => p.program_kind !== 'catalog').map(p => (
                      <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                    ))}
                  </optgroup>
                  {programs.some(p => p.program_kind === 'catalog') && (
                    <optgroup label="Rehab catalog">
                      {programs.filter(p => p.program_kind === 'catalog').map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </Field>
              <Field label="How many weeks">
                <input type="number" inputMode="numeric" min="1" max="52" value={bulkDuration} onChange={(e) => setBulkDuration(parseInt(e.target.value) || 4)} className={INPUT} />
              </Field>
            </>
          ) : (
            <Field label="Nutrition plan" hint="This replaces the plan they have now.">
              <select value={selectedNutrition || ''} onChange={(e) => setSelectedNutrition(e.target.value || null)} className={SELECT}>
                <option value="">Choose a plan</option>
                {nutritionPlans.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
          )}
          {bulkError && <p role="alert" className="text-[15px] text-red-300 px-1">{bulkError}</p>}
          <button type="button" onClick={handleBulkAssign} disabled={bulkAssigning || (bulkAction === 'program' ? !selectedProgram : !selectedNutrition)} className={BUTTON}>
            {bulkAssigning ? 'Saving' : `Give to ${selectedUsers.size} ${selectedUsers.size === 1 ? 'client' : 'clients'}`}
          </button>
        </div>
      </Sheet>
    </>
  )
}
