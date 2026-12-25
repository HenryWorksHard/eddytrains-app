'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ChevronLeft, Plus, Target, Trash2, CircleCheck, Loader2, X } from 'lucide-react'
import BottomNav from '../components/BottomNav'
import FloatingMenu from '../components/FloatingMenu'
import GoalsSkeleton from '@/components/skeletons/GoalsSkeleton'
import { useFadeInOnLoad } from '../lib/useFadeInOnLoad'

type Goal = {
  id: string
  title: string
  kind: 'lift' | 'workouts' | 'body_weight' | 'custom'
  metric: string | null
  target_value: number | null
  current_value: number
  target_date: string | null
  achieved: boolean
  achieved_at: string | null
  created_at: string
}

const fetcher = (url: string) => fetch(url).then((r) => r.json())

const KIND_LABELS: Record<Goal['kind'], { label: string; desc: string; placeholder: string }> = {
  lift: {
    label: 'Lift target',
    desc: 'Tracks your max tested 1RM for this exercise.',
    placeholder: 'e.g. Back Squat',
  },
  workouts: {
    label: 'Workout count',
    desc: 'Counts completed workouts from the day this goal was set.',
    placeholder: '',
  },
  body_weight: {
    label: 'Body weight',
    desc: 'Tracks your body weight over time. Update manually for now.',
    placeholder: '',
  },
  custom: {
    label: 'Custom',
    desc: "Anything you want to track. You'll update progress manually.",
    placeholder: '',
  },
}

export default function GoalsPage() {
  const { data, mutate, isLoading } = useSWR<{ goals: Goal[] }>('/api/goals', fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 60000,
  })
  const [adding, setAdding] = useState(false)
  const fadeIn = useFadeInOnLoad(!!data)

  if (!data) return <GoalsSkeleton />

  const active = (data?.goals || []).filter((g) => !g.achieved)
  const achieved = (data?.goals || []).filter((g) => g.achieved)

  return (
    <div className="min-h-screen pb-nav">
      {/* A main section: the menu button floats top-left, like Home. */}
      <FloatingMenu />
      <header className={`px-4 pt-2 ${fadeIn ?? ''}`}>
        <div className="h-10" />
        <div className="px-1 pt-2 flex items-center justify-between gap-3">
          <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight">Goals</h1>
          <button
            onClick={() => setAdding(true)}
            className="h-10 px-4 inline-flex items-center gap-1.5 rounded-full bg-yellow-400 text-black font-semibold text-[15px] active:scale-95 transition-transform"
          >
            <Plus className="w-4 h-4" strokeWidth={2.4} />
            Add goal
          </button>
        </div>
      </header>

      <main className={`px-4 pt-5 pb-4 space-y-8 ${fadeIn ?? ''}`}>
        {active.length === 0 && achieved.length === 0 && (
          <div className="rounded-3xl bg-white/[0.075] p-7 text-center">
            <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4">
              <Target className="w-7 h-7 text-yellow-400" />
            </div>
            <h2 className="text-[17px] font-semibold text-white mb-1">Set your first goal</h2>
            <p className="text-zinc-400 text-[15px] mb-6">
              A concrete target makes every session matter.
            </p>
            <button
              onClick={() => setAdding(true)}
              className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-full bg-yellow-400 text-black font-semibold active:scale-[0.98] transition-transform"
            >
              <Plus className="w-5 h-5" />
              Add a goal
            </button>
          </div>
        )}

        {active.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between px-1 mb-3">
              <h2 className="text-[17px] font-semibold text-white">Active</h2>
              <span className="text-sm text-zinc-400 tabular-nums">{active.length}</span>
            </div>
            <div className="space-y-3">
              {active.map((g) => (
                <GoalCard key={g.id} goal={g} onChange={mutate} />
              ))}
            </div>
          </section>
        )}

        {achieved.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between px-1 mb-3">
              <h2 className="text-[17px] font-semibold text-white">Achieved</h2>
              <span className="text-sm text-zinc-400 tabular-nums">{achieved.length}</span>
            </div>
            <div className="space-y-3">
              {achieved.map((g) => (
                <GoalCard key={g.id} goal={g} onChange={mutate} />
              ))}
            </div>
          </section>
        )}
      </main>

      <BottomNav />

      {adding && <AddGoalModal onClose={() => setAdding(false)} onAdded={() => mutate()} />}
    </div>
  )
}

function GoalCard({ goal, onChange }: { goal: Goal; onChange: () => void }) {
  const [updating, setUpdating] = useState(false)
  const [customValue, setCustomValue] = useState<string>('')
  // Optimistic override of current_value while the PATCH is in flight.
  // Cleared on success (parent SWR refetch supersedes us) or on error.
  const [optimisticValue, setOptimisticValue] = useState<number | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const displayValue = optimisticValue ?? goal.current_value
  const pct =
    goal.target_value && goal.target_value > 0
      ? Math.min(100, Math.round((displayValue / goal.target_value) * 100))
      : null

  const handleDelete = async () => {
    if (!confirm('Delete this goal?')) return
    setUpdating(true)
    await fetch(`/api/goals/${goal.id}`, { method: 'DELETE' })
    setUpdating(false)
    onChange()
  }

  const handleCustomUpdate = async () => {
    const n = Number(customValue)
    if (Number.isNaN(n)) return
    // Flip the displayed number/bar instantly. The PATCH happens in the
    // background; on failure we revert and surface a small inline error.
    setOptimisticValue(n)
    setUpdateError(null)
    setCustomValue('')
    setUpdating(true)
    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_value: n }),
      })
      if (!res.ok) throw new Error('failed')
      // Re-fetch goals so server-side fields (achieved, achieved_at) sync.
      onChange()
      setOptimisticValue(null)
    } catch {
      setOptimisticValue(null)
      setUpdateError("Couldn't update, try again")
    } finally {
      setUpdating(false)
    }
  }

  return (
    <div className="rounded-3xl bg-white/[0.075] p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex-1 min-w-0">
          <p className={`text-[17px] font-semibold leading-snug break-words ${goal.achieved ? 'text-zinc-300' : 'text-white'}`}>{goal.title}</p>
          <p className="text-zinc-500 text-[13px] mt-0.5">
            {KIND_LABELS[goal.kind].label}
            {goal.metric ? ` · ${goal.metric}` : ''}
            {goal.target_date ? ` · by ${new Date(goal.target_date).toLocaleDateString()}` : ''}
          </p>
        </div>
        {goal.achieved ? (
          <span className="flex items-center gap-1.5 text-yellow-400 text-[13.5px] font-medium flex-shrink-0 pt-0.5">
            <CircleCheck className="w-5 h-5" />
            Achieved
          </span>
        ) : (
          <button
            onClick={handleDelete}
            disabled={updating}
            className="w-9 h-9 -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-zinc-500 hover:text-red-400 transition-colors flex-shrink-0"
            aria-label="Delete goal"
          >
            {updating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
          </button>
        )}
      </div>

      {goal.target_value !== null && (
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-white font-bold tabular-nums text-[19px]">
              {displayValue}
              <span className="text-zinc-500 font-normal text-[15px]"> / {goal.target_value}</span>
            </span>
            {pct !== null && <span className="text-[13px] text-zinc-400 tabular-nums">{pct}%</span>}
          </div>
          <div className="h-[6px] bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full bg-yellow-400 transition-all"
              style={{ width: `${pct ?? 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Manual-update input for custom / body_weight goals */}
      {!goal.achieved && (goal.kind === 'custom' || goal.kind === 'body_weight') && (
        <div className="mt-4">
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
              placeholder={`Current (${displayValue})`}
              className="flex-1 min-w-0 h-12 px-4 bg-white/10 rounded-2xl text-white text-base placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
            />
            <button
              onClick={handleCustomUpdate}
              disabled={updating || customValue === ''}
              className="h-12 px-5 rounded-full bg-white/10 text-white font-semibold text-[15px] active:scale-95 transition-transform disabled:opacity-50"
            >
              Update
            </button>
          </div>
          {updateError && (
            <p className="mt-2 text-[13px] text-red-400">{updateError}</p>
          )}
        </div>
      )}
    </div>
  )
}

function AddGoalModal({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [kind, setKind] = useState<Goal['kind']>('lift')
  const [title, setTitle] = useState('')
  const [metric, setMetric] = useState('')
  const [targetValue, setTargetValue] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    const res = await fetch('/api/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        kind,
        metric: kind === 'lift' ? metric : undefined,
        target_value: targetValue || undefined,
        target_date: targetDate || undefined,
      }),
    })
    setSaving(false)
    if (res.ok) {
      onAdded()
      onClose()
    }
  }

  const label = 'block text-[13.5px] font-medium text-zinc-400 mb-2'
  const field =
    'w-full h-12 px-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400'

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-end lg:items-center justify-center">
      <form
        onSubmit={handleSave}
        className="w-full max-w-md max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] overflow-y-auto bg-[rgba(24,24,24,0.92)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-3xl lg:rounded-3xl px-5 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] space-y-5"
      >
        <div className="flex justify-center">
          <div className="w-10 h-1 bg-white/20 rounded-full" />
        </div>
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-semibold text-white">New goal</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-zinc-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>
          <label className={label}>Kind</label>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(KIND_LABELS) as Goal['kind'][]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`h-11 px-3 rounded-full text-[14px] font-medium transition-colors ${
                  kind === k
                    ? 'bg-yellow-400 text-black'
                    : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                {KIND_LABELS[k].label}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-zinc-500 mt-2">{KIND_LABELS[kind].desc}</p>
        </div>

        <div>
          <label className={label}>Title</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Squat 200kg by December"
            className={field}
          />
        </div>

        {kind === 'lift' && (
          <div>
            <label className={label}>Exercise</label>
            <input
              type="text"
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
              placeholder={KIND_LABELS.lift.placeholder}
              className={field}
            />
            <p className="text-[13px] text-zinc-500 mt-2">
              Matches your tested 1RM for this exercise. You can update your 1RMs in the{' '}
              <Link href="/1rm-tracking" className="text-yellow-400">
                1RM tracker
              </Link>
              .
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className={label}>
              Target {kind === 'lift' ? '(kg)' : kind === 'workouts' ? '(count)' : ''}
            </label>
            <input
              type="number"
              inputMode="decimal"
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              placeholder="200"
              className={field}
            />
          </div>
          <div className="min-w-0">
            <label className={label}>By (optional)</label>
            {/* WebKit gives date inputs a wide minimum width; without min-w-0
                and appearance-none it runs off the right of the sheet. */}
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className={`${field} min-w-0 max-w-full appearance-none text-left [color-scheme:dark]`}
            />
          </div>
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-14 rounded-full bg-white/10 hover:bg-white/15 text-white font-semibold text-[17px] transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !title}
            className="flex-1 h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Add goal'}
          </button>
        </div>
      </form>
    </div>
  )
}
