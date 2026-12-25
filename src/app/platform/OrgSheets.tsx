'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { Eye, Trash2 } from 'lucide-react'
import { BUTTON, BUTTON_QUIET, Field, INPUT, PILL_DANGER, PILL_QUIET, SELECT, Sheet } from '@/components/admin/ui'
import { TIERS, addCompany, addTrainer, priceOf, saveCompany, savePlan, slugify, viewAs, type Org } from './orgs'

// The sheets for managing a trainer or a company. Used by Trainers and Companies.

const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
export const STATUS: Record<string, string> = { active: 'Active', trialing: 'On trial', canceled: 'Cancelled', past_due: 'Payment due' }

/** Runs a save, shows what went wrong, and keeps the button from being pressed twice. */
function useSave(onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await job()
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

const Problem = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="text-[15px] text-red-300 px-1">{children}</p> : null)

type FormField = { name: string; label: string; type?: string; placeholder?: string; required?: boolean; minLength?: number; hint?: string; autoComplete?: string }

function FormSheet({
  title, open, onClose, onDone, fields, start, submit, action, children,
}: {
  title: string
  open: boolean
  onClose: () => void
  onDone: () => void
  fields: FormField[]
  start: Record<string, string>
  submit: (form: Record<string, string>) => Promise<void>
  action: string
  children?: (form: Record<string, string>, set: (change: Record<string, string>) => void) => ReactNode
}) {
  const [form, setForm] = useState(start)
  const set = (change: Record<string, string>) => setForm((f) => ({ ...f, ...change }))
  const { busy, error, run } = useSave(() => { setForm(start); onDone() })
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void run(() => submit(form))
  }
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <form onSubmit={onSubmit} className="space-y-4">
        {fields.map((f) => (
          <Field key={f.name} label={f.label} hint={f.hint}>
            <input
              type={f.type ?? 'text'}
              value={form[f.name] ?? ''}
              onChange={(e) => set({ [f.name]: e.target.value })}
              placeholder={f.placeholder}
              required={f.required}
              minLength={f.minLength}
              autoComplete={f.autoComplete ?? 'off'}
              className={INPUT}
            />
          </Field>
        ))}
        {children?.(form, set)}
        <Problem>{error}</Problem>
        <button type="submit" disabled={busy} className={BUTTON}>{busy ? 'Saving' : action}</button>
      </form>
    </Sheet>
  )
}

const TierSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Field label="Plan">
    <select value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
      {TIERS.map((t) => <option key={t.value} value={t.value}>{t.label}, ${t.price} a month</option>)}
    </select>
  </Field>
)

export function AddTrainerSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  return (
    <FormSheet
      title="Add a trainer"
      open={open}
      onClose={onClose}
      onDone={onDone}
      action="Add trainer"
      start={{ fullName: '', email: '', password: '', orgName: '', tier: 'starter', accessType: 'trial', expiryDate: '' }}
      submit={(f) => addTrainer({ ...f, orgSlug: slugify(f.orgName) })}
      fields={[
        { name: 'fullName', label: 'Full name', placeholder: 'John Smith', required: true },
        { name: 'email', label: 'Email', type: 'email', placeholder: 'trainer@example.com', required: true },
        { name: 'password', label: 'Password', type: 'password', required: true, minLength: 6, hint: 'They can change it once they sign in.', autoComplete: 'new-password' },
        { name: 'orgName', label: 'Business name', placeholder: 'Smith Fitness', required: true },
      ]}
    >
      {(f, set) => (
        <>
          <TierSelect value={f.tier} onChange={(tier) => set({ tier })} />
          <Field label="Access">
            <select value={f.accessType} onChange={(e) => set({ accessType: e.target.value })} className={SELECT}>
              <option value="trial">14 day trial</option>
              <option value="lifetime">For good</option>
              <option value="custom">Until a date</option>
            </select>
          </Field>
          {f.accessType === 'custom' && (
            <Field label="Ends on">
              <input type="date" required value={f.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} className={INPUT} />
            </Field>
          )}
        </>
      )}
    </FormSheet>
  )
}

const COMPANY_FIELDS: FormField[] = [
  { name: 'name', label: 'Company name', placeholder: 'Adelaide Fitness', required: true },
  { name: 'slug', label: 'Link name', placeholder: 'adelaide-fitness', required: true, hint: 'Letters, numbers and dashes.' },
  { name: 'customMonthlyPrice', label: 'Price a month ($)', type: 'number', placeholder: '500' },
  { name: 'maxTrainers', label: 'Most trainers allowed', type: 'number', placeholder: '5' },
]

export function AddCompanySheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  return (
    <FormSheet
      title="Add a company"
      open={open}
      onClose={onClose}
      onDone={onDone}
      action="Add company"
      start={{ name: '', slug: '', customMonthlyPrice: '', maxTrainers: '5', adminFullName: '', adminEmail: '', adminPassword: '' }}
      submit={addCompany}
      fields={[
        ...COMPANY_FIELDS,
        { name: 'adminFullName', label: 'Admin full name', placeholder: 'John Smith' },
        { name: 'adminEmail', label: 'Admin email', type: 'email', placeholder: 'admin@adelaidefitness.com', required: true },
        { name: 'adminPassword', label: 'Admin password', type: 'password', required: true, minLength: 6, autoComplete: 'new-password' },
      ]}
    />
  )
}

/** Removing takes every client and program with it, so the name has to be typed. */
function Remove({ org, warning, remove, onDone }: { org: Org; warning: string; remove: (id: string) => Promise<void>; onDone: () => void }) {
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const { busy, error, run } = useSave(onDone)
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={PILL_DANGER}>
        <Trash2 className="w-4 h-4" />
        Remove
      </button>
    )
  }
  return (
    <div className="w-full rounded-3xl bg-red-500/10 p-4 space-y-3">
      <p className="text-[15px] text-red-200">{warning} This cannot be undone.</p>
      <Field label={`Type ${org.name} to confirm`}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="none" autoComplete="off" className={INPUT} />
      </Field>
      <Problem>{error}</Problem>
      <div className="flex gap-2">
        <button type="button" disabled={busy || typed !== org.name} onClick={() => run(() => remove(org.id))} className="h-10 px-4 rounded-full bg-red-500 text-white text-[14px] font-semibold disabled:opacity-40">
          {busy ? 'Removing' : 'Remove for good'}
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className={PILL_QUIET}>Keep it</button>
      </div>
    </div>
  )
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 px-4 py-3">
    <span className="text-[15px] text-zinc-400">{label}</span>
    <span className="text-[15px] text-white text-right min-w-0 break-words">{children}</span>
  </div>
)

const ViewAs = ({ org }: { org: Org }) => {
  const { busy, error, run } = useSave(() => {})
  return (
    <>
      <button type="button" disabled={busy} onClick={() => run(() => viewAs(org.id))} className={PILL_QUIET}>
        <Eye className="w-4 h-4" />
        View their app
      </button>
      <Problem>{error}</Problem>
    </>
  )
}

export function TrainerSheet({ org, remove, onClose, onDone }: { org: Org; remove: (id: string) => Promise<void>; onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = useState({ tier: org.subscription_tier, status: org.subscription_status, price: org.custom_monthly_price?.toString() ?? '' })
  const { busy, error, run } = useSave(onDone)
  return (
    <Sheet open onClose={onClose} title={org.owner?.full_name || org.name}>
      <div className="rounded-3xl bg-white/[0.06] divide-y divide-white/[0.06]">
        <Fact label="Business">{org.name}</Fact>
        <Fact label="Email">{org.owner?.email ?? 'None'}</Fact>
        <Fact label="Clients">{org.clientCount}</Fact>
        <Fact label="Joined">{day(org.created_at)}</Fact>
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        <ViewAs org={org} />
        {org.owner_id && <Link href={`/platform/trainers/${org.owner_id}`} className={PILL_QUIET}>See their clients</Link>}
      </div>
      <div className="space-y-4 mt-6">
        <TierSelect value={plan.tier} onChange={(tier) => setPlan({ ...plan, tier })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <select value={plan.status} onChange={(e) => setPlan({ ...plan, status: e.target.value })} className={SELECT}>
              {Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="Own price ($)">
            <input type="number" min={0} inputMode="numeric" value={plan.price} onChange={(e) => setPlan({ ...plan, price: e.target.value })} placeholder={String(priceOf({ ...org, custom_monthly_price: null, subscription_tier: plan.tier }))} className={INPUT} />
          </Field>
        </div>
        <Problem>{error}</Problem>
        <button type="button" disabled={busy} onClick={() => run(() => savePlan(org.id, plan))} className={BUTTON}>{busy ? 'Saving' : 'Save plan'}</button>
      </div>
      <div className="mt-6">
        <Remove org={org} remove={remove} onDone={onDone} warning={`This deletes the trainer's account, all ${org.clientCount} of their clients, and every program and workout.`} />
      </div>
    </Sheet>
  )
}

export function CompanySheet({ org, trainers, remove, onClose, onDone }: { org: Org; trainers: { id: string; name: string; clientCount: number }[]; remove: (id: string) => Promise<void>; onClose: () => void; onDone: () => void }) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <FormSheet
        title={`Edit ${org.name}`}
        open
        onClose={onClose}
        onDone={onDone}
        action="Save changes"
        start={{ name: org.name, slug: org.slug, customMonthlyPrice: org.custom_monthly_price?.toString() ?? '', maxTrainers: org.max_trainers?.toString() ?? '5' }}
        submit={(f) => saveCompany(org.id, f)}
        fields={COMPANY_FIELDS}
      />
    )
  }
  return (
    <Sheet open onClose={onClose} title={org.name}>
      <div className="rounded-3xl bg-white/[0.06] divide-y divide-white/[0.06]">
        <Fact label="Admin">{org.owner?.full_name || org.owner?.email || 'None'}</Fact>
        <Fact label="Trainers">{trainers.length} of {org.max_trainers ?? 5}</Fact>
        <Fact label="Clients">{org.clientCount}</Fact>
        <Fact label="Price">{org.custom_monthly_price ? `$${org.custom_monthly_price} a month` : 'Not set'}</Fact>
        <Fact label="Joined">{day(org.created_at)}</Fact>
      </div>
      {trainers.length > 0 && (
        <div className="mt-3 rounded-3xl bg-white/[0.06] divide-y divide-white/[0.06]">
          {trainers.map((t) => (
            <Link key={t.id} href={`/platform/trainers/${t.id}`} className="flex items-center justify-between gap-4 px-4 py-3 text-[15px] text-white">
              {t.name}
              <span className="text-zinc-400">{t.clientCount} {t.clientCount === 1 ? 'client' : 'clients'}</span>
            </Link>
          ))}
        </div>
      )}
      <button type="button" onClick={() => setEditing(true)} className={`${BUTTON_QUIET} mt-4`}>Edit company</button>
      <div className="flex flex-wrap gap-2 mt-4">
        <ViewAs org={org} />
        <Remove org={org} remove={remove} onDone={onDone} warning={`This deletes the company, its ${trainers.length} trainers and all of their clients and data.`} />
      </div>
    </Sheet>
  )
}
