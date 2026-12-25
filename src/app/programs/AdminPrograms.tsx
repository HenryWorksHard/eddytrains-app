import { createClient } from '@/app/lib/supabase/server'
import { getEffectiveOrgId } from '@/app/lib/org-context'
import Link from 'next/link'
import { Dumbbell, Plus } from 'lucide-react'
import AdminHeader from '@/components/AdminHeader'
import { Empty, List, PILL, Section, Tag } from '@/components/admin/ui'
import ProgramCard from '@/components/ProgramCard'
import AdminShell from '@/components/AdminShell'

interface Program {
  id: string
  name: string
  description: string | null
  category: string
  duration_weeks: number | null
  difficulty: string
  is_active: boolean
  created_at: string
  program_kind: string
  slug: string | null
}

const categories = [
  { id: 'strength', label: 'Strength training' },
  { id: 'cardio', label: 'Cardio' },
  { id: 'hyrox', label: 'Hyrox' },
  { id: 'hybrid', label: 'Hybrid' },
]

async function getPrograms(): Promise<Program[]> {
  const supabase = await createClient()

  const orgId = await getEffectiveOrgId()
  if (!orgId) return []

  const { data } = await supabase
    .from('programs')
    .select('*')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })

  return (data as Program[]) || []
}

/** How many clients are on each program right now. */
async function clientsOn(ids: string[]): Promise<Record<string, number>> {
  if (ids.length === 0) return {}
  const supabase = await createClient()
  const { data } = await supabase.from('client_programs').select('program_id, client_id').eq('is_active', true).in('program_id', ids)
  const clients: Record<string, Set<string>> = {}
  for (const r of data ?? []) (clients[r.program_id] ??= new Set()).add(r.client_id)
  return Object.fromEntries(Object.entries(clients).map(([id, set]) => [id, set.size]))
}

function groupByCategory(programs: Program[]) {
  const grouped: Record<string, Program[]> = {}

  categories.forEach(cat => {
    grouped[cat.id] = []
  })
  grouped['other'] = []

  programs.forEach(program => {
    const cat = program.category?.toLowerCase() || 'other'
    if (grouped[cat]) {
      grouped[cat].push(program)
    } else {
      grouped['other'].push(program)
    }
  })

  return grouped
}

export default async function AdminPrograms({ kind }: { kind?: string }) {
  const allPrograms = await getPrograms()

  // Two libraries, one table. 'custom' is what a trainer builds for specific
  // clients; 'catalog' is the sellable rehab set the landing page points at.
  const activeKind = kind === 'catalog' ? 'catalog' : 'custom'
  const customPrograms = allPrograms.filter(p => p.program_kind !== 'catalog')
  const catalogPrograms = allPrograms.filter(p => p.program_kind === 'catalog')
  const programs = activeKind === 'catalog' ? catalogPrograms : customPrograms
  const groupedPrograms = groupByCategory(programs)

  const onIt = await clientsOn(programs.map((p) => p.id))

  const tabs = [
    { id: 'custom', label: 'Client programs', count: customPrograms.length },
    { id: 'catalog', label: 'Rehab catalog', count: catalogPrograms.length },
  ]
  const newHref = activeKind === 'catalog' ? '/programs/new?kind=catalog' : '/programs/new'
  const rows = (list: Program[]) => (
    <List>
      {list.map((program) => (
        <ProgramCard
          key={program.id}
          program={program}
          onIt={onIt[program.id]}
          note={activeKind === 'catalog' && !program.slug ? <Tag tone="red">Can&apos;t be sold yet</Tag> : undefined}
        />
      ))}
    </List>
  )

  return (
    <AdminShell>
      <AdminHeader
        title="Programs"
        subtitle={activeKind === 'catalog' ? 'Rehab programs sold on the website' : 'Programs you build for your clients'}
        action={<Link href={newHref} className={PILL}><Plus className="w-4 h-4" />New program</Link>}
      />

      <div className="flex gap-2">
        {tabs.map((tab) => {
          const on = activeKind === tab.id
          return (
            <Link
              key={tab.id}
              href={tab.id === 'custom' ? '/programs' : `/programs?kind=${tab.id}`}
              aria-current={on ? 'page' : undefined}
              className={`h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-medium whitespace-nowrap active:scale-95 transition-transform ${on ? 'bg-yellow-400 text-black' : 'bg-white/[0.08] text-zinc-300'}`}
            >
              {tab.label}
              <span className={`tabular-nums ${on ? 'opacity-60' : 'text-zinc-500'}`}>{tab.count}</span>
            </Link>
          )
        })}
      </div>

      {programs.length === 0 ? (
        <div className="mt-4">
          <Empty
            icon={<Dumbbell className="w-7 h-7" />}
            title={activeKind === 'catalog' ? 'No rehab programs yet' : 'No programs yet'}
            detail={activeKind === 'catalog' ? 'Build one here and give it the same link name as on the website. Then people can buy it.' : 'Build your first program, then give it to a client.'}
          >
            <Link href={newHref} className={PILL}>New program</Link>
          </Empty>
        </div>
      ) : activeKind === 'catalog' ? (
        <div className="mt-4">
          {rows(programs)}
          <p className="text-[13px] text-zinc-500 mt-3 px-1">A program can be sold once its link name matches the one on the website. That is how a purchase knows which program to hand over.</p>
        </div>
      ) : (
        [...categories, { id: 'other', label: 'Other' }]
          .filter((c) => groupedPrograms[c.id].length > 0)
          .map((c, i) => (
            <Section key={c.id} title={c.label} className={i === 0 ? 'mt-5' : 'mt-7'} right={`${groupedPrograms[c.id].length}`}>
              {rows(groupedPrograms[c.id])}
            </Section>
          ))
      )}
    </AdminShell>
  )
}
