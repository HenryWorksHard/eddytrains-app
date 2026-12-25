'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect, useCallback, useRef, type FocusEvent, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, CircleCheck, Ban } from 'lucide-react'
import { createClient } from '../lib/supabase/client'
import SaveIndicator from '../components/SaveIndicator'

interface ExerciseSet {
  setNumber: number
  reps: string
  intensityType: string
  intensityValue: string
}

interface Exercise {
  id: string
  name: string
  orderIndex: number
  notes?: string
  supersetGroup?: string
  sets: ExerciseSet[]
  exercise_uuid?: string  // Global exercise ID for cross-workout tracking
}

interface SetLog {
  setNumber: number
  weight: number | null
  reps: number | null
  // Display only: the set was skipped on the workout screen.
  skipped?: boolean
}

interface PreviousLog {
  setNumber: number
  weight: number | null
  reps: number | null
}

interface ExerciseLoggerProps {
  exercise: Exercise
  index: number
  workoutId: string
  scheduledDate: string
  getOrCreateWorkoutLog: (workoutId: string, scheduledDate: string) => Promise<string | null>
  existingLogId?: string
  onDataChange?: () => void
  onAllSetsLogged?: (exerciseId: string, allLogged: boolean) => void  // Notify parent when all sets logged
  previousLogs?: PreviousLog[]  // Previous week's logs for reference
  // The set of this exercise open for editing, if any. The page keeps it so
  // only one set on the whole page is in edit mode at a time.
  editingSetNumber?: number | null
  /** The page calls this before Complete or a date change, so a set that's
   *  open with typed values is saved first (and to the right date). */
  registerFlush?: (flush: (() => Promise<void>) | null) => void
  onEditSet?: (setNumber: number | null) => void
}

// Typed entry, the same rules as the workout screen: weight up to 4 digits
// with up to 2 decimals ("," accepted as the decimal mark), reps whole.
const WEIGHT_PATTERN = /^\d{0,4}([.,]\d{0,2})?$/
const REPS_PATTERN = /^\d{0,4}$/

const PRIMARY_BUTTON = 'w-full h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100'

// Select the whole value when a box is tapped, so typing replaces it.
function selectOnFocus(e: FocusEvent<HTMLInputElement>) {
  const el = e.currentTarget
  requestAnimationFrame(() => {
    try {
      el.setSelectionRange(0, el.value.length)
    } catch {
      // Some input types don't support selection; nothing to do.
    }
  })
}

// One big number box, as on the workout screen. Module level so the input
// keeps its identity, and its focus, across re-renders while typing.
function EntryBox({
  inputRef,
  value,
  placeholder,
  unit,
  label,
  inputMode,
  enterKeyHint,
  onChange,
  onEnter,
}: {
  inputRef?: Ref<HTMLInputElement>
  value: string
  placeholder: string
  unit: string
  label: string
  inputMode: 'decimal' | 'numeric'
  enterKeyHint: 'next' | 'done'
  onChange: (value: string) => void
  onEnter: () => void
}) {
  return (
    <label className="flex-1 min-w-0 h-[66px] rounded-2xl bg-white/10 flex items-center justify-between gap-2 px-4 cursor-text transition-colors focus-within:bg-yellow-400/10 focus-within:shadow-[inset_0_0_0_2px_#facc15]">
      <input
        ref={inputRef}
        type="text"
        inputMode={inputMode}
        pattern={inputMode === 'numeric' ? '[0-9]*' : undefined}
        enterKeyHint={enterKeyHint}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={selectOnFocus}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onEnter()
          }
        }}
        className="w-full min-w-0 bg-transparent text-[28px] font-bold tracking-[-0.01em] tabular-nums text-white placeholder:text-zinc-600 outline-none"
      />
      <span className="text-[15px] text-zinc-400 shrink-0">{unit}</span>
    </label>
  )
}

export default function ExerciseLogger({
  exercise,
  index,
  workoutId,
  scheduledDate,
  getOrCreateWorkoutLog,
  existingLogId,
  onDataChange,
  onAllSetsLogged,
  previousLogs = [],
  editingSetNumber = null,
  onEditSet,
  registerFlush,
}: ExerciseLoggerProps) {
  const supabase = createClient()
  const [expanded, setExpanded] = useState(false)
  const [logs, setLogs] = useState<Map<number, SetLog>>(new Map())
  const [saving, setSaving] = useState(false)
  // What's typed in the set being edited. Nothing is saved until Save set.
  const [draft, setDraft] = useState<{ weight: string; reps: string }>({ weight: '', reps: '' })
  const weightInputRef = useRef<HTMLInputElement>(null)
  const repsInputRef = useRef<HTMLInputElement>(null)

  // Reset state and load existing logs when date or log ID changes
  useEffect(() => {
    // Reset state for new date
    setLogs(new Map())
    setExpanded(false)
    
    if (existingLogId) {
      loadExistingLogs(existingLogId)
    }
  }, [existingLogId, scheduledDate])

  const loadExistingLogs = async (logId: string) => {
    const { data: existingSetLogs } = await supabase
      .from('set_logs')
      .select('set_number, weight_kg, reps_completed, is_skipped')
      .eq('workout_log_id', logId)
      .eq('exercise_id', exercise.id)

    if (existingSetLogs && existingSetLogs.length > 0) {
      const newLogs = new Map<number, SetLog>()
      existingSetLogs.forEach(sl => {
        newLogs.set(sl.set_number, {
          setNumber: sl.set_number,
          weight: sl.weight_kg,
          reps: sl.reps_completed,
          skipped: sl.is_skipped === true
        })
      })
      setLogs(newLogs)
      setExpanded(true) // Auto-expand if has data
    }
  }

  // Count logged sets
  // Audit fix (2026-08-23): require BOTH weight AND reps to count a set
  // as logged. Previously "|| null" meant typing just a weight (or just
  // reps) flipped the workout to auto-complete with half-empty data.
  const loggedCount = Array.from(logs.values()).filter(l => l.weight !== null && l.reps !== null).length
  const totalSets = exercise.sets.length
  const allLogged = loggedCount === totalSets && totalSets > 0

  // Notify parent when completion state changes
  useEffect(() => {
    onAllSetsLogged?.(exercise.id, allLogged)
  }, [allLogged, exercise.id, onAllSetsLogged])

  // Format intensity display
  const formatIntensity = (type: string, value: string) => {
    switch (type) {
      case 'rir': return `${value} RIR`
      case 'rpe': return `RPE ${value}`
      case 'percentage': return `${value}%`
      case 'time': return `${value}s`
      case 'failure': return 'To failure'
      default: return value
    }
  }

  // Save a set - uses scheduledDate explicitly to ensure correct date
  const saveSet = useCallback(async (setNumber: number, weight: number | null, reps: number | null) => {
    // Update local state immediately
    setLogs(prev => {
      const newLogs = new Map(prev)
      newLogs.set(setNumber, { setNumber, weight, reps })
      return newLogs
    })
    
    // Notify parent of data change
    onDataChange?.()

    // Save to database with explicit scheduledDate
    setSaving(true)
    try {
      // Get user for user_id
      const user = await getVerifiedUser(supabase)
      if (!user) {
        setSaving(false)
        return
      }

      const workoutLogId = await getOrCreateWorkoutLog(workoutId, scheduledDate)
      if (!workoutLogId) {
        setSaving(false)
        return
      }

      await supabase
        .from('set_logs')
        .upsert({
          workout_log_id: workoutLogId,
          exercise_id: exercise.id,
          exercise_uuid: exercise.exercise_uuid || null,  // Global exercise ID
          // Cascade fix (2026-08-26): snapshot name so these sets survive
          // a later program edit (exercise_id → null). The legacy /log
          // logger was missing this.
          exercise_name: exercise.name || null,
          user_id: user.id,  // For access control and queries
          set_number: setNumber,
          weight_kg: weight,
          reps_completed: reps
        }, {
          onConflict: 'workout_log_id,exercise_id,set_number'
        })
    } catch (err) {
      console.error('Failed to save set:', err)
    }
    setSaving(false)
  }, [workoutId, exercise.id, exercise.exercise_uuid, scheduledDate, getOrCreateWorkoutLog])

  // ---------- Typed values are never lost ----------
  // What's typed in the open set is saved when the set is left by any route
  // except Cancel: Save set, tapping another set, collapsing, Complete, a
  // date change, or leaving the page. Nothing is written if nothing changed,
  // and an untouched empty set is never saved as an empty row.
  const parseDraft = (d: { weight: string; reps: string }) => {
    const weightText = d.weight.replace(',', '.')
    const parsedWeight = weightText === '' ? null : parseFloat(weightText)
    const parsedReps = d.reps === '' ? null : parseInt(d.reps)
    return {
      weight: parsedWeight !== null && Number.isNaN(parsedWeight) ? null : parsedWeight,
      reps: parsedReps !== null && Number.isNaN(parsedReps) ? null : parsedReps,
    }
  }
  const commitDraft = (setNumber: number, d: { weight: string; reps: string }): Promise<void> => {
    const { weight, reps } = parseDraft(d)
    const cur = logs.get(setNumber)
    if ((cur?.weight ?? null) === weight && (cur?.reps ?? null) === reps) return Promise.resolve()
    if (weight === null && reps === null && !cur) return Promise.resolve()
    return saveSet(setNumber, weight, reps)
  }
  const commitRef = useRef(commitDraft)
  commitRef.current = commitDraft
  const draftRef = useRef(draft)
  draftRef.current = draft
  // Set when the open set was already saved or cancelled, so leaving it
  // doesn't act a second time.
  const handledRef = useRef(false)
  // What the page last flushed (before Complete or a date change). Leaving
  // the set only saves again if more was typed since, so a date change can't
  // write the same values to the new date.
  const flushedRef = useRef<{ weight: string; reps: string } | null>(null)
  const openSetRef = useRef<number | null>(null)
  // The date the open set was opened on. A save after the page moved to
  // another date would land on the wrong day, so it's skipped.
  const openDateRef = useRef(scheduledDate)
  const unflushed = () => {
    const f = flushedRef.current
    const d = draftRef.current
    return !f || f.weight !== d.weight || f.reps !== d.reps
  }

  useEffect(() => {
    const prev = openSetRef.current
    if (prev !== null && prev !== editingSetNumber && !handledRef.current && unflushed() && openDateRef.current === scheduledDate) {
      void commitRef.current(prev, draftRef.current)
    }
    handledRef.current = false
    flushedRef.current = null
    openSetRef.current = editingSetNumber
    openDateRef.current = scheduledDate
    if (editingSetNumber === null) {
      registerFlush?.(null)
      return
    }
    const n = editingSetNumber
    registerFlush?.(async () => {
      if (handledRef.current || openSetRef.current !== n) return
      flushedRef.current = { ...draftRef.current }
      await commitRef.current(n, draftRef.current)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingSetNumber])

  // Leaving the page with a set open.
  useEffect(() => {
    return () => {
      const n = openSetRef.current
      if (n !== null && !handledRef.current && unflushed()) void commitRef.current(n, draftRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------- Display helpers (no data changes) ----------

  const first = exercise.sets[0]
  const sameReps = exercise.sets.every(s => s.reps === first?.reps)
  const firstIntensity = first && (first.intensityValue || first.intensityType === 'failure')
    ? formatIntensity(first.intensityType, first.intensityValue)
    : ''
  // e.g. "3 sets of 8-12, 2 RIR"
  const targetsLine = (() => {
    if (totalSets === 0) return null
    const setWord = totalSets === 1 ? 'set' : 'sets'
    const repsPart = sameReps
      ? (first?.reps ? `${totalSets} ${setWord} of ${first.reps}` : `${totalSets} ${setWord}`)
      : `${totalSets} ${setWord}: ${exercise.sets.map(s => s.reps || '-').join(', ')}`
    return firstIntensity ? `${repsPart}, ${firstIntensity}` : repsPart
  })()

  const setTarget = (set: ExerciseSet) => {
    const reps = set.reps ? `${set.reps} reps` : ''
    const intensity = set.intensityValue || set.intensityType === 'failure'
      ? formatIntensity(set.intensityType, set.intensityValue)
      : ''
    return [reps, intensity].filter(Boolean).join(', ')
  }

  const formatLogged = (log: SetLog) => {
    if (log.weight !== null && log.weight > 0) return `${log.weight} kg × ${log.reps ?? 0}`
    return `${log.reps ?? 0} reps`
  }

  // Only one of weight and reps saved: shown, but not counted as logged.
  const formatPartial = (log: SetLog) =>
    log.weight !== null ? `${log.weight} kg` : `${log.reps} reps`

  const lastWeekHint = (setNumber: number) => {
    const prev = previousLogs.find(p => p.setNumber === setNumber)
    if (prev?.weight) return `Last week ${prev.weight} kg${prev.reps !== null && prev.reps !== undefined ? ` × ${prev.reps}` : ''}`
    if (prev?.reps) return `Last week ${prev.reps} reps`
    return null
  }

  const startEdit = (setNumber: number) => {
    // Moving to another set in this exercise: save what was typed first.
    if (editingSetNumber !== null && editingSetNumber !== setNumber) {
      handledRef.current = true
      void commitDraft(editingSetNumber, draft)
    }
    const log = logs.get(setNumber)
    // flushSync so the boxes exist inside this tap and iOS lets the
    // keyboard open on the weight box.
    flushSync(() => {
      setDraft({
        weight: log?.weight !== null && log?.weight !== undefined ? String(log.weight) : '',
        reps: log?.reps !== null && log?.reps !== undefined ? String(log.reps) : '',
      })
      onEditSet?.(setNumber)
    })
    weightInputRef.current?.focus()
  }

  const cancelEdit = () => {
    handledRef.current = true
    onEditSet?.(null)
  }

  // Same values the old inline boxes sent: empty is null, weight a float,
  // reps a whole number. Nothing typed and nothing saved yet: just closes.
  const saveEdit = (setNumber: number) => {
    handledRef.current = true
    void commitDraft(setNumber, draft)
    onEditSet?.(null)
  }

  const renderSetRow = (set: ExerciseSet) => {
    const n = set.setNumber
    const log = logs.get(n)
    const logged = !!log && log.weight !== null && log.reps !== null
    const partial = !!log && !logged && (log.weight !== null || log.reps !== null)
    const skipped = !!log && !logged && !partial && log.skipped === true
    return (
      <button
        key={n}
        type="button"
        onClick={() => startEdit(n)}
        className="w-full flex items-center gap-3 py-3 text-left border-b border-white/10 last:border-b-0"
        aria-label={logged ? `Edit set ${n}` : skipped ? `Set ${n}, skipped` : `Log set ${n}`}
      >
        <span className="w-12 shrink-0 text-[13px] text-zinc-500">Set {n}</span>
        {logged && log ? (
          <span className="flex-1 min-w-0 text-[17px] font-semibold text-white tabular-nums">{formatLogged(log)}</span>
        ) : partial && log ? (
          <span className="flex-1 min-w-0 text-[17px] font-semibold text-zinc-400 tabular-nums">{formatPartial(log)}</span>
        ) : skipped ? (
          <span className="flex-1 min-w-0 text-[15px] font-medium text-orange-400">Skipped</span>
        ) : (
          <span className="flex-1 min-w-0 text-[15px] text-zinc-500">{setTarget(set) || 'Not logged yet'}</span>
        )}
        {logged ? (
          <CircleCheck className="w-[22px] h-[22px] text-yellow-400 shrink-0" />
        ) : partial ? (
          <span className="text-[13px] font-medium text-yellow-400 shrink-0">Not logged</span>
        ) : skipped ? (
          <Ban className="w-5 h-5 text-orange-400 shrink-0" />
        ) : null}
      </button>
    )
  }

  const renderEditSet = (set: ExerciseSet) => {
    const n = set.setNumber
    const prevLog = previousLogs.find(p => p.setNumber === n)
    const hint = lastWeekHint(n)
    const target = setTarget(set)
    return (
      <div key={n} className="py-4 border-b border-white/10 last:border-b-0">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15px] font-semibold text-white shrink-0">
            Set {n}
            {target && <span className="ml-2 text-[13px] font-normal text-zinc-500">{target}</span>}
          </span>
          {hint && <span className="text-[13px] text-zinc-500 tabular-nums truncate">{hint}</span>}
        </div>

        {/* On a laptop the Save button sits beside the boxes. */}
        <div className="mt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-2.5">
        <div className="flex gap-2.5">
          <EntryBox
            inputRef={weightInputRef}
            value={draft.weight}
            placeholder={prevLog?.weight?.toString() || '0'}
            unit="kg"
            label={`Set ${n} weight in kg`}
            inputMode="decimal"
            enterKeyHint="next"
            onChange={(v) => {
              if (WEIGHT_PATTERN.test(v)) setDraft(d => ({ ...d, weight: v }))
            }}
            onEnter={() => repsInputRef.current?.focus()}
          />
          <EntryBox
            inputRef={repsInputRef}
            value={draft.reps}
            placeholder={prevLog?.reps?.toString() || '0'}
            unit="reps"
            label={`Set ${n} reps`}
            inputMode="numeric"
            enterKeyHint="done"
            onChange={(v) => {
              if (REPS_PATTERN.test(v)) setDraft(d => ({ ...d, reps: v }))
            }}
            onEnter={() => saveEdit(n)}
          />
        </div>

        <button
          type="button"
          // Keep focus in the box being typed in until the save runs.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => saveEdit(n)}
          className={`${PRIMARY_BUTTON} mt-4 lg:mt-0 lg:w-auto lg:h-auto lg:px-12`}
        >
          Save set {n}
        </button>
        </div>

        <div className="flex justify-end mt-1.5 -mb-2">
          <button
            type="button"
            onClick={cancelEdit}
            className="h-10 px-1 text-[13.5px] font-medium text-zinc-400 active:text-white"
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  const partialExercise = loggedCount > 0
  const summary = partialExercise
    ? `${loggedCount} of ${totalSets} sets`
    : `${totalSets} × ${first?.reps || '-'}`

  return (
    <div className="rounded-3xl bg-white/[0.075]">
      {/* Compact row, always visible. Tap to show or hide the sets. */}
      <button
        type="button"
        onClick={() => {
          if (expanded && editingSetNumber !== null) onEditSet?.(null)
          setExpanded(!expanded)
        }}
        aria-expanded={expanded}
        className="w-full min-h-[56px] px-5 py-3.5 flex items-center gap-3 text-left"
      >
        {allLogged && <CircleCheck className="w-[22px] h-[22px] text-yellow-400 shrink-0" />}
        <span
          className={`flex-1 min-w-0 text-[15px] leading-snug line-clamp-2 break-words ${
            allLogged ? 'text-zinc-400' : 'text-white font-medium'
          }`}
        >
          {exercise.name}
        </span>
        <SaveIndicator saving={saving} />
        <span className={`text-[13px] shrink-0 tabular-nums ${partialExercise ? 'text-zinc-400' : 'text-zinc-500'}`}>
          {summary}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* Sets: read-only rows like the workout screen; tap one to edit it */}
      {expanded && (
        <div className="px-5 pb-2 border-t border-white/10">
          {targetsLine && <p className="text-[13.5px] text-zinc-400 pt-3">{targetsLine}</p>}
          {exercise.sets.map((set) =>
            editingSetNumber === set.setNumber ? renderEditSet(set) : renderSetRow(set)
          )}
          
          {exercise.notes && (
            <p className="text-zinc-500 text-[13px] italic pt-1 pb-2">{exercise.notes}</p>
          )}
        </div>
      )}
    </div>
  )
}
