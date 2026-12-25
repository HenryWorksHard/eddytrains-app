'use client'

import useSWR from 'swr'
import { BookOpen, Building2, CircleCheck, DollarSign, Inbox, Mail, PenLine, UserCheck, Users } from 'lucide-react'
import AppLoading from '@/components/AppLoading'
import NativeAppHidden from '@/components/NativeAppHidden'
import { Avatar, CalmCard, HeroButton, HeroCard, HomeGreeting, List, Row, Section, Tile } from '@/components/admin/ui'
import { apiFetch } from '@/app/lib/api'
import { createClient } from '@/app/lib/supabase/client'
import { getVerifiedUser } from '@/app/lib/auth-claims'
import { GUIDE_LABELS, type Contact } from '@/app/lib/contacts-shared'
import { call, people } from './contacts/api'
import { loadPlatform } from './orgs'
import { areaList } from '@/app/lib/intake'

// The super admin's Home, laid out like a client's: the one thing to do next,
// the numbers, then who is new. Managing happens on the pages behind the tiles.

type Enquiry = { id: string; first_name: string | null; last_name: string | null; areas: string[]; created_at: string }

const ICON = 'w-[22px] h-[22px]'
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })

async function loadHome() {
  const supabase = createClient()
  const user = await getVerifiedUser(supabase)
  const [me, enquiries] = await Promise.all([
    user ? supabase.from('profiles').select('full_name').eq('id', user.id).single() : null,
    apiFetch('/api/enquiries?status=new&limit=5').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ])
  return {
    name: me?.data?.full_name?.trim().split(/\s+/)[0] ?? null,
    enquiries: (enquiries?.submissions ?? []) as Enquiry[],
    waiting: (enquiries?.counts?.new ?? 0) as number,
  }
}

export default function PlatformHome() {
  const home = useSWR('admin:home', loadHome)
  const platform = useSWR('admin:platform', loadPlatform)
  const contacts = useSWR('admin:contacts', () => call<{ contacts: Contact[]; ready: boolean }>('/api/admin/contacts'))

  if (!home.data || (!platform.data && !platform.error)) return <AppLoading />

  const { name, enquiries, waiting } = home.data
  const nameOf = (e: Enquiry) => [e.first_name, e.last_name].filter(Boolean).join(' ') || 'No name'
  const first = enquiries[0]
  const p = platform.data
  const newest = (contacts.data?.contacts ?? []).filter((c) => c.guides.length > 0 || c.client).slice(0, 5)

  return (
    <>
      <HomeGreeting name={name} />

      <div className="mt-5">
        {first ? (
          <HeroCard
            label={waiting === 1 ? 'New enquiry' : `${waiting} new enquiries`}
            title={nameOf(first)}
            detail={`${first.areas.length ? `${areaList(first.areas)}, ` : ''}sent ${day(first.created_at)}`}
          >
            <HeroButton href={`/enquiries/${first.id}`}>Open enquiry</HeroButton>
          </HeroCard>
        ) : (
          <CalmCard icon={<CircleCheck className="w-6 h-6" />} title="No enquiries waiting" detail="New injury forms from the website show up here." />
        )}
      </div>

      <section className="mt-7 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile href="/platform/contacts" title={contacts.data ? contacts.data.contacts.length.toLocaleString() : '-'} subtitle="contacts" icon={<Users className={ICON} />} />
        <Tile href="/platform/trainers" title={p ? String(p.clients) : '-'} subtitle={p?.clients === 1 ? 'client' : 'clients'} icon={<UserCheck className={ICON} />} />
        <Tile href="/platform/companies" title={p ? String(p.companies.length) : '-'} subtitle={p?.companies.length === 1 ? 'company' : 'companies'} icon={<Building2 className={ICON} />} />
        <NativeAppHidden>
          <Tile href="/platform/trainers" title={p ? `$${p.mrr.toLocaleString()}` : '-'} subtitle="a month from trainers" icon={<DollarSign className={ICON} />} />
        </NativeAppHidden>
      </section>

      <div className="lg:grid lg:grid-cols-2 lg:gap-x-6">
        {enquiries.length > 1 && (
          <Section title="Waiting on a call">
            <List>
              {enquiries.slice(1).map((e) => (
                <Row key={e.id} href={`/enquiries/${e.id}`} leading={<Avatar name={nameOf(e)} />} title={nameOf(e)} subtitle={areaList(e.areas) || 'No area given'} right={day(e.created_at)} />
              ))}
            </List>
          </Section>
        )}
        {newest.length > 0 && (
          <Section title="Newest contacts">
            <List>
              {newest.map((c) => (
                <Row
                  key={c.email}
                  href="/platform/contacts"
                  leading={<Avatar name={c.name ?? c.email} />}
                  title={c.name ?? c.email}
                  subtitle={c.client ? (c.buyer ? 'Bought a program' : 'Client') : `${GUIDE_LABELS[c.guides[0].guide] ?? 'Free'} guide`}
                  right={day(c.since)}
                />
              ))}
            </List>
          </Section>
        )}
      </div>

      <section className="mt-7 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile href="/platform/contacts/email" title="Write an email" subtitle={contacts.data ? `to ${people(contacts.data.contacts.length)} or a group` : 'to a group'} icon={<PenLine className={ICON} />} />
        <Tile href="/enquiries" title="Enquiries" subtitle={waiting ? `${waiting} new` : 'all picked up'} icon={<Inbox className={ICON} />} />
        <Tile href="/platform/guides" title="Free guides" subtitle="sign-ups and sales" icon={<BookOpen className={ICON} />} />
        <Tile href="/platform/emails" title="Account emails" subtitle="what sends by itself" icon={<Mail className={ICON} />} />
      </section>
    </>
  )
}
