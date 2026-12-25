'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { memo, useState, useEffect, useRef, type FocusEvent, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { ChevronUp, ChevronLeft, ChevronRight, X, Search, ArrowLeftRight, History, Loader2, Ban, RotateCcw, CircleCheck, Plus } from 'lucide-react'
import TutorialModal from './TutorialModal'
import { createClient } from '../../lib/supabase/client'
import PRCelebration from '../../components/PRCelebration'
import { estimateOneRm } from '../../lib/tonnage'
import { hapticImpact, hapticNotify } from '@/lib/native'
import { isCardioExercise as isCardioExerciseFor, isSetLogged, isStepsExerciseName } from './exerciseStatus'
import { OPEN_EXERCISE_EVENT, openExercise, useUnloggedDrafts } from './WorkoutProgress'

interface ExerciseSet {
  set_number: number
  reps: string
  intensity_type: string
  intensity_value: string
  rest_bracket?: string
  weight_type?: string
  notes?: string
  // Cardio fields
  cardio_type?: string
  cardio_value?: string
  cardio_unit?: string
  heart_rate_zone?: string
}

interface SetLog {
  set_number: number
  weight_kg: number | null
  reps_completed: number | null
  steps_completed?: number | null
  // Per-set skip: distinct from the per-exercise Skip button in the
  // card header (which marks the whole exercise opted-out).
  is_skipped?: boolean
}

interface Exercise {
  id: string
  name: string
  muscle_group: string
}

interface PersonalBest {
  weight_kg: number
  reps: number
}

type SkipReasonCategory = 'injury' | 'equipment' | 'time' | 'other'

interface SkipState {
  reasonCategory: SkipReasonCategory | null
  reasonDetails: string | null
}

interface ExerciseCardProps {
  exerciseId: string
  exerciseName: string
  index: number
  sets: ExerciseSet[]
  notes?: string
  supersetGroup?: string
  tutorialUrl?: string
  tutorialSteps?: string[]
  intensitySummary: string
  calculatedWeight?: number | null
  previousLogs?: SetLog[]
  existingLogs?: SetLog[]  // Saved logs from THIS session (e.g. resuming a completed workout)
  personalBest?: PersonalBest | null
  onLogUpdate: (exerciseId: string, setNumber: number, weight: number | null, reps: number | null, steps?: number | null) => void
  onSetSkipToggle?: (exerciseId: string, setNumber: number, skipped: boolean) => void
  onExerciseSwap?: (exerciseId: string, newExerciseName: string, isCustom: boolean) => void
  workoutExerciseId?: string
  // Skip plumbing — passed down from WorkoutClient so the per-exercise
  // skip API calls have enough context to find or create the workout_log.
  workoutId?: string
  scheduledDate?: string
  existingSkip?: SkipState | null
  onSkipChange?: (exerciseId: string, skip: SkipState | null) => void
  // Restored swap from a previous session — if set, the card mounts in
  // the swapped state (title shows the new name, "Swapped" badge appears).
  // Keeps the UI consistent with set_logs.swapped_exercise_name after a
  // page reload.
  existingSwap?: { newName: string; isCustom: boolean } | null
  // The first exercise not yet complete (WorkoutClient decides). It opens on
  // its own as the focus card; everything else starts as a compact row.
  isCurrent?: boolean
  // Finished: every set logged or skipped, or the exercise skipped. Decides
  // whether the card stays open when it stops being the current one.
  isDone?: boolean
  // The next unfinished exercise, for the "Next: ..." button a finished card
  // shows. Null on the last one.
  nextExercise?: { id: string; name: string } | null
}

// Shared tokens for the workout screen.
const PILL = 'h-[34px] px-3.5 rounded-full bg-white/10 text-[13.5px] font-medium inline-flex items-center gap-1.5 active:scale-95 transition-transform'
const PRIMARY_BUTTON = 'w-full h-14 rounded-full bg-yellow-400 text-black font-semibold text-[17px] inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100'

// Typed set entry. Each pattern is checked on every keystroke so the box can
// only ever hold something we can parse: weight up to 4 digits with up to 2
// decimals ("," accepted as the decimal mark), reps and steps whole numbers.
const WEIGHT_PATTERN = /^\d{0,4}([.,]\d{0,2})?$/
const REPS_PATTERN = /^\d{0,4}$/
const STEPS_PATTERN = /^\d{0,6}$/
const MAX_WEIGHT_KG = 1000
const MAX_REPS = 1000
const MAX_STEPS = 100000

interface SetDraft {
  setNumber: number
  weight: string
  reps: string
  steps: string
}

// The boxes the client actually typed in for one set. A box not in here
// shows the prefill instead (dimmed), so an untouched set never looks entered.
type DraftField = 'weight' | 'reps' | 'steps'
type DraftEdits = Partial<Record<DraftField, string>>

// No value and not skipped: what an undone skip or cardio completion leaves.
function isEmptyLog(log: SetLog): boolean {
  return log.weight_kg == null && log.reps_completed == null && log.steps_completed == null && log.is_skipped !== true
}

// Empty weight is allowed (bodyweight). Returns value null for empty.
function parseWeight(raw: string): { value: number | null; valid: boolean } {
  const t = raw.trim()
  if (t === '') return { value: null, valid: true }
  const n = Number(t.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > MAX_WEIGHT_KG) return { value: null, valid: false }
  return { value: Math.round(n * 100) / 100, valid: true }
}

// Reps and steps are required whole numbers.
function parseWhole(raw: string, max: number): { value: number | null; valid: boolean } {
  const t = raw.trim()
  if (!/^\d+$/.test(t)) return { value: null, valid: false }
  const n = parseInt(t, 10)
  if (n > max) return { value: null, valid: false }
  return { value: n, valid: true }
}

// Select the whole value when a box is tapped, so typing replaces the
// prefilled number instead of appending to it.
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

// One big number box. Defined at module level (not inside the card) so the
// input keeps its identity, and its focus, across re-renders while typing.
function EntryBox({
  inputRef,
  value,
  unit,
  label,
  inputMode,
  enterKeyHint,
  dimmed,
  onChange,
  onEnter,
}: {
  inputRef?: Ref<HTMLInputElement>
  value: string
  unit: string
  label: string
  inputMode: 'decimal' | 'numeric'
  enterKeyHint: 'next' | 'done'
  // A prefilled value nobody has typed over yet: drawn like a placeholder
  // so it doesn't read as entered.
  dimmed: boolean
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
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={selectOnFocus}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onEnter()
          }
        }}
        className={`w-full min-w-0 bg-transparent text-[28px] font-bold tracking-[-0.01em] tabular-nums placeholder:text-zinc-600 outline-none ${dimmed ? 'text-zinc-500' : 'text-white'}`}
      />
      <span className="text-[15px] text-zinc-400 shrink-0">{unit}</span>
    </label>
  )
}

// Exercise Swap Modal Component
function SwapExerciseModal({
  exerciseName,
  muscleGroup,
  onSelect,
  onClose,
  clientId
}: {
  exerciseName: string
  muscleGroup: string
  onSelect: (name: string, isCustom: boolean, customExerciseId?: string) => void
  onClose: () => void
  clientId: string
}) {
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [customExercises, setCustomExercises] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [showCustomInput, setShowCustomInput] = useState(false)
  const [customName, setCustomName] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const supabase = createClient()
  
  useEffect(() => {
    loadExercises()
  }, [muscleGroup])
  
  const loadExercises = async () => {
    setLoading(true)
    
    // Load exercises with same muscle group
    const { data: standardExercises } = await supabase
      .from('exercises')
      .select('id, name, muscle_group')
      .eq('muscle_group', muscleGroup)
      .neq('name', exerciseName)
      .order('name')
    
    // Load client's custom exercises
    const { data: clientCustom } = await supabase
      .from('client_custom_exercises')
      .select('id, name')
      .eq('client_id', clientId)
      .order('name')
    
    setExercises(standardExercises || [])
    setCustomExercises(clientCustom || [])
    setLoading(false)
  }
  
  const handleSaveCustom = async () => {
    if (!customName.trim()) return
    
    // Save to client_custom_exercises
    const { data, error } = await supabase
      .from('client_custom_exercises')
      .insert({
        client_id: clientId,
        name: customName.trim(),
        category: muscleGroup
      })
      .select('id')
      .single()
    
    if (!error) {
      onSelect(customName.trim(), true, data?.id)
    }
  }
  
  // Filter exercises by search query
  const filteredExercises = exercises.filter(ex => 
    ex.name.toLowerCase().includes(searchQuery.toLowerCase())
  )
  const filteredCustom = customExercises.filter(ex => 
    ex.name.toLowerCase().includes(searchQuery.toLowerCase())
  )
  
  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-end lg:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-[rgba(24,24,24,0.92)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-3xl lg:rounded-3xl w-full max-w-md min-h-[65dvh] max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] overflow-hidden pb-[env(safe-area-inset-bottom)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 bg-white/20 rounded-full" />
        </div>
        {/* Header */}
        <div className="px-5 pt-2 pb-4 shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[17px] font-semibold text-white">Swap exercise</h3>
            <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-zinc-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
          {/* Search Input */}
          {!showCustomInput && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search exercises"
                className="w-full h-12 pl-10 pr-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
              />
            </div>
          )}
        </div>
        
        {/* Content */}
        <div className="px-5 pb-5 overflow-y-auto flex-1 min-h-0">
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="w-8 h-8 border-2 border-yellow-400 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : showCustomInput ? (
            <div className="space-y-4">
              <button
                onClick={() => setShowCustomInput(false)}
                className="inline-flex items-center gap-1 text-yellow-400 text-[14px] font-medium"
              >
                <ChevronLeft className="w-4 h-4" />
                Back to list
              </button>
              <div>
                <label className="text-[13.5px] text-zinc-400 mb-2 block">Exercise name</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Enter exercise name"
                  className="w-full h-12 px-4 bg-white/10 rounded-2xl text-base text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
                  autoFocus
                />
              </div>
              <button
                onClick={handleSaveCustom}
                disabled={!customName.trim()}
                className={PRIMARY_BUTTON}
              >
                Use this exercise
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {/* Client's custom exercises first */}
              {filteredCustom.length > 0 && (
                <>
                  <div className="text-[13.5px] font-medium text-zinc-400 mb-2 px-1">
                    Your custom exercises
                  </div>
                  {filteredCustom.map((ex) => (
                    <button
                      key={ex.id}
                      onClick={() => onSelect(ex.name, true, ex.id)}
                      className="w-full text-left px-4 py-3.5 bg-white/10 hover:bg-white/15 rounded-2xl text-[15px] text-white transition-colors flex items-center gap-2"
                    >
                      <span className="text-yellow-400">★</span>
                      {ex.name}
                    </button>
                  ))}
                </>
              )}
              
              {/* Standard exercises */}
              {filteredCustom.length > 0 && filteredExercises.length > 0 && (
                <div className="text-[13.5px] font-medium text-zinc-400 mt-4 mb-2 px-1">
                  {muscleGroup.charAt(0).toUpperCase() + muscleGroup.slice(1)} exercises
                </div>
              )}
              {filteredExercises.map((ex) => (
                <button
                  key={ex.id}
                  onClick={() => onSelect(ex.name, false)}
                  className="w-full text-left px-4 py-3.5 bg-white/10 hover:bg-white/15 rounded-2xl text-[15px] text-white transition-colors"
                >
                  {ex.name}
                </button>
              ))}
              
              {/* Other option */}
              <button
                onClick={() => setShowCustomInput(true)}
                className="w-full text-left px-4 py-3.5 bg-white/10 hover:bg-white/15 rounded-2xl text-[15px] font-medium text-yellow-400 transition-colors mt-4 inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Add a custom exercise
              </button>
              
              {filteredExercises.length === 0 && filteredCustom.length === 0 && searchQuery && (
                <p className="text-zinc-500 text-[14px] text-center py-4">
                  No exercises found for "{searchQuery}"
                </p>
              )}
              
              {exercises.length === 0 && customExercises.length === 0 && !searchQuery && (
                <p className="text-zinc-500 text-[14px] text-center py-4">
                  No alternative exercises found for this muscle group.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// Skip Exercise Modal — bottom sheet with reason chips + optional details.
// Mirrors the swap modal styling.
function SkipExerciseModal({
  exerciseName,
  initial,
  submitting,
  onConfirm,
  onClose,
}: {
  exerciseName: string
  initial: SkipState | null
  submitting: boolean
  onConfirm: (skip: SkipState) => void
  onClose: () => void
}) {
  const [category, setCategory] = useState<SkipReasonCategory | null>(initial?.reasonCategory ?? null)
  const [details, setDetails] = useState(initial?.reasonDetails ?? '')

  const chips: { value: SkipReasonCategory; label: string }[] = [
    { value: 'injury', label: 'Injury' },
    { value: 'equipment', label: 'Equipment' },
    { value: 'time', label: 'Short on time' },
    { value: 'other', label: 'Other' },
  ]

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-end lg:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-[rgba(24,24,24,0.92)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.08] rounded-t-3xl lg:rounded-3xl w-full max-w-md min-h-[65dvh] max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] overflow-hidden pb-[env(safe-area-inset-bottom)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 bg-white/20 rounded-full" />
        </div>
        <div className="px-5 pt-2 pb-3 shrink-0">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-[17px] font-semibold text-white">Skip exercise</h3>
            <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-zinc-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-[15px] text-zinc-400 truncate">{exerciseName}</p>
        </div>

        <div className="px-5 py-3 overflow-y-auto flex-1 space-y-5">
          <div>
            <label className="block text-[13.5px] font-medium text-zinc-400 mb-2">Reason (optional)</label>
            <div className="flex flex-wrap gap-2">
              {chips.map((c) => {
                const selected = category === c.value
                return (
                  <button
                    key={c.value}
                    onClick={() => setCategory(selected ? null : c.value)}
                    className={`h-[34px] px-3.5 rounded-full text-[13.5px] font-medium transition-colors ${
                      selected
                        ? 'bg-yellow-400 text-black'
                        : 'bg-white/10 text-zinc-300 hover:bg-white/15'
                    }`}
                  >
                    {c.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="block text-[13.5px] font-medium text-zinc-400 mb-2">Details (optional)</label>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value.slice(0, 500))}
              placeholder="What happened? (visible to your coach)"
              rows={3}
              className="w-full px-4 py-3 bg-white/10 rounded-2xl text-white text-base placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400 resize-none"
            />
            <p className="text-[12.5px] text-zinc-500 mt-1">{details.length}/500</p>
          </div>
        </div>

        <div className="px-5 pt-3 pb-5 flex gap-2.5 shrink-0">
          <button
            onClick={onClose}
            className="flex-1 h-14 bg-white/10 hover:bg-white/15 text-white font-semibold text-[17px] rounded-full transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm({ reasonCategory: category, reasonDetails: details.trim() || null })}
            disabled={submitting}
            className="flex-1 h-14 inline-flex items-center justify-center gap-2 bg-yellow-400 hover:bg-yellow-500 disabled:opacity-50 text-black font-semibold text-[17px] rounded-full transition-colors"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
            Skip exercise
          </button>
        </div>
      </div>
    </div>
  )
}

function ExerciseCardInner({
  exerciseId,
  exerciseName,
  index,
  sets,
  notes,
  supersetGroup,
  tutorialUrl,
  tutorialSteps,
  intensitySummary,
  calculatedWeight,
  previousLogs = [],
  existingLogs,
  personalBest,
  onLogUpdate,
  onSetSkipToggle,
  onExerciseSwap,
  workoutExerciseId,
  workoutId,
  scheduledDate,
  existingSkip,
  onSkipChange,
  existingSwap,
  isCurrent = false,
  isDone = false,
  nextExercise = null,
}: ExerciseCardProps) {
  // Expansion: the current exercise opens on its own as the focus card and
  // everything else starts as a compact row. A tap overrides that until the
  // exercise stops (or starts) being current, then it follows focus again,
  // so a finished exercise folds away and the next one opens.
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null)
  const [prevIsCurrent, setPrevIsCurrent] = useState(isCurrent)
  if (prevIsCurrent !== isCurrent) {
    setPrevIsCurrent(isCurrent)
    // Just finished (was current, isn't now): stay open so the "Next" button
    // is right there, and moving on is the client's call. Only when it really
    // is finished: undoing a skip on an earlier exercise also stops this one
    // being current, and then it should fold away, not leave two open.
    setUserExpanded(prevIsCurrent && !isCurrent && isDone ? true : null)
  }
  const expanded = userExpanded ?? isCurrent

  // Opened from elsewhere (a header segment, another card's Next button).
  useEffect(() => {
    const onOpen = (e: Event) => {
      if ((e as CustomEvent<string>).detail === exerciseId) setUserExpanded(true)
    }
    window.addEventListener(OPEN_EXERCISE_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EXERCISE_EVENT, onOpen)
  }, [exerciseId])

  const [skip, setSkip] = useState<SkipState | null>(existingSkip ?? null)
  const [showSkipModal, setShowSkipModal] = useState(false)
  const [skipSubmitting, setSkipSubmitting] = useState(false)

  // Seed localLogs from existingLogs (saved data for this session) on
  // first mount. This lets "View Workout" on a completed day show the
  // weights the client already logged, while still allowing edits.
  const [localLogs, setLocalLogs] = useState<Map<number, SetLog>>(() => {
    if (existingLogs && existingLogs.length > 0) {
      const m = new Map<number, SetLog>()
      existingLogs.forEach(l => m.set(l.set_number, l))
      return m
    }
    return new Map()
  })
  const [showSwapModal, setShowSwapModal] = useState(false)
  // Seed from existingSwap (restored from set_logs.swapped_exercise_name)
  // so a swap survives across page reloads. Falls back to the program's
  // exercise_name for unswapped sessions.
  const [currentExerciseName, setCurrentExerciseName] = useState(existingSwap?.newName || exerciseName)
  // Exercise history drawer state
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historySessions, setHistorySessions] = useState<
    { workoutLogId: string; date: string | null; sets: { setNumber: number; weight: number; reps: number }[] }[]
  >([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [clientId, setClientId] = useState<string | null>(null)
  const [muscleGroup, setMuscleGroup] = useState<string>('other')
  // Typed set entry. editingSet is a set the client tapped on purpose (to fix
  // a logged one, or jump ahead); null means "the next open set". drafts
  // holds what was typed, per set number, and only the boxes actually typed
  // in. It is kept when another set is tapped, so going back to a set shows
  // what was typed there; only Log, Cancel or a skip clear it.
  const [editingSet, setEditingSet] = useState<number | null>(null)
  const [drafts, setDrafts] = useState<Map<number, DraftEdits>>(() => new Map())
  // Values a set had when "Skip set" was tapped on it, so "Undo skip" can put
  // them back instead of leaving the set empty.
  const preSkipLogsRef = useRef<Map<number, SetLog>>(new Map())
  const unloggedDraftRegistry = useUnloggedDrafts()
  const entryRef = useRef<HTMLDivElement>(null)
  const weightInputRef = useRef<HTMLInputElement>(null)
  const repsInputRef = useRef<HTMLInputElement>(null)
  const stepsInputRef = useRef<HTMLInputElement>(null)
  const [prCelebration, setPRCelebration] = useState<{
    show: boolean
    weight: number
    reps: number
  }>({ show: false, weight: 0, reps: 0 })
  const [sessionBest, setSessionBest] = useState<{ weight: number; reps: number } | null>(null)
  const supabase = createClient()

  // Get client ID and muscle group on mount
  useEffect(() => {
    const init = async () => {
      const user = await getVerifiedUser(supabase)
      if (user) setClientId(user.id)
      
      // Get muscle group for this exercise
      const { data: exerciseData } = await supabase
        .from('exercises')
        .select('muscle_group')
        .eq('name', exerciseName)
        .single()
      
      if (exerciseData?.muscle_group) {
        setMuscleGroup(exerciseData.muscle_group)
      }
    }
    init()
  }, [exerciseName])

  // When existingLogs arrives asynchronously (loadTodaySession is async),
  // seed localLogs once. The seededRef ensures we never overwrite user
  // edits — once we've seeded (or the user types), we stop.
  const seededRef = useRef(false)
  useEffect(() => {
    if (existingLogs && existingLogs.length > 0 && !seededRef.current) {
      seededRef.current = true
      const m = new Map<number, SetLog>()
      existingLogs.forEach(l => m.set(l.set_number, l))
      setLocalLogs(m)
    } else if (existingLogs && seededRef.current) {
      // Already seeded, usually by a set logged here before the saved
      // session finished loading. Pick up the saved sets that arrived after
      // that, without touching any set this card already holds a value for.
      setLocalLogs(prev => {
        let next: Map<number, SetLog> | null = null
        for (const l of existingLogs) {
          const cur = prev.get(l.set_number)
          if (cur && (!isEmptyLog(cur) || isEmptyLog(l))) continue
          if (!next) next = new Map(prev)
          next.set(l.set_number, l)
        }
        return next ?? prev
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingLogs])

  // Sync `skip` from the existingSkip prop. useState only takes the
  // initial value on first mount — when WorkoutClient loads skips async
  // after mount, the prop updates but local state stayed null, so the
  // card never rendered as Skipped on revisit. Always-sync is safe here
  // because the user's skip/undo actions immediately call onSkipChange,
  // which round-trips through parent state and back into the prop.
  useEffect(() => {
    setSkip(existingSkip ?? null)
  }, [existingSkip?.reasonCategory, existingSkip?.reasonDetails])

  // Same fix for swap: the swap restore from workout_exercise_swaps is
  // async; without this, a swap done in a previous visit wouldn't show
  // when the user reopens the workout.
  useEffect(() => {
    setCurrentExerciseName(existingSwap?.newName || exerciseName)
  }, [existingSwap?.newName, exerciseName])

  // NOTE: We intentionally do NOT copy previousLogs into localLogs
  // previousLogs is historical data (last session) - for "Last week" display only
  // localLogs should only contain data entered in THIS session
  // This prevents old workout data from showing as "logged" when viewing future dates

  // Check if this is a new PR (compare estimated 1RM using Epley formula)
  const isNewPR = (weight: number, reps: number): boolean => {
    if (!weight || !reps) return false
    
    // Shared estimator — matches /progress + /1rm-tracking (audit fix 2026-08-26)
    const estimated1RM = estimateOneRm(weight, reps)

    // Compare to personal best (if exists)
    if (personalBest) {
      const bestEstimated1RM = estimateOneRm(personalBest.weight_kg, personalBest.reps)
      if (estimated1RM > bestEstimated1RM) return true
    }
    
    // Compare to session best
    if (sessionBest) {
      const sessionEstimated1RM = sessionBest.weight * (1 + sessionBest.reps / 30)
      if (estimated1RM > sessionEstimated1RM) return true
    } else if (!personalBest) {
      // No previous data, any logged set with weight is a PR
      return weight > 0 && reps > 0
    }
    
    return false
  }

  // Log one set. This is what the wheel picker's confirm used to do, now fed
  // by the typed boxes: update THIS set only (no cascade), autosave through
  // onLogUpdate, then the haptic.
  const commitSet = (setNumber: number, weight: number | null, reps: number | null, steps?: number | null, quiet = false) => {
    if (!setNumber) return // Safety check

    // Fresh values replace whatever "Undo skip" would have put back.
    preSkipLogsRef.current.delete(setNumber)

    // Update local state for THIS set only — no cascade. Subsequent sets
    // stay unlogged; their boxes prefill from the most recently logged set
    // via getPreviousSetValues, so a repeat is one tap on Log and a drop or
    // pyramid set is a quick edit. Logging a value clears a per-set skip,
    // the same way WorkoutClient's handleLogUpdate does, so the two stay in
    // step. Functional update, so several sets logged in one tap (finishing
    // with typed sets) don't overwrite each other.
    setLocalLogs(prev => {
      const current = prev.get(setNumber) || { set_number: setNumber, weight_kg: null, reps_completed: null, steps_completed: null }
      const updated = (steps !== undefined && steps !== null)
        ? { ...current, steps_completed: steps, is_skipped: false }
        : { ...current, weight_kg: weight, reps_completed: reps, is_skipped: false }
      const newMap = new Map(prev)
      newMap.set(setNumber, updated)
      return newMap
    })

    // Audit fix (2026-08-23): pass steps through so the parent can persist
    // it. Steps-based exercises previously never made it past localLogs.
    onLogUpdate(exerciseId, setNumber, weight, reps, steps ?? null)

    // PR celebration disabled for now (glitchy)
    // TODO: Re-enable when fixed
    // if (weight && reps && personalBest && isNewPR(weight, reps)) {
    //   setPRCelebration({ show: true, weight, reps })
    //   setSessionBest({ weight, reps })
    // } else
    // Confirm the set in the hand, not just on the screen. Logging happens
    // mid-lift with the phone on a bench, often without looking, so a tap is
    // the fastest honest signal that the number went in. A session best gets
    // the heavier success pattern instead, so a PR feels different from a
    // routine set without needing the celebration modal that was disabled
    // above for being glitchy.
    let isSessionBest = false
    if (weight && reps) {
      // Update session best if better
      const estimated1RM = estimateOneRm(weight, reps)
      if (!sessionBest || estimated1RM > estimateOneRm(sessionBest.weight, sessionBest.reps)) {
        setSessionBest({ weight, reps })
        isSessionBest = !!sessionBest // not the very first set of the session
      }
    }
    // Quiet: logged from the finish prompt, where completing gives its own buzz.
    if (quiet) return
    if (isSessionBest) hapticNotify('success')
    else hapticImpact('light')
  }

  // Per-set skip toggle. WorkoutClient owns persistence; mirror the change
  // here too, because localLogs only seeds from existingLogs once and would
  // otherwise never see a skip made after the first set was logged.
  const toggleSetSkip = (setNumber: number, skipped: boolean) => {
    if (!onSetSkipToggle) return
    clearDrafts([setNumber])

    // Skipping a logged set clears its values. Remember them so "Undo skip"
    // can put them back.
    if (skipped) {
      const cur = localLogs.get(setNumber)
      if (cur && isSetLogged(cur, isStepsExercise)) preSkipLogsRef.current.set(setNumber, cur)
      else preSkipLogsRef.current.delete(setNumber)
    }
    const restore = skipped ? undefined : preSkipLogsRef.current.get(setNumber)
    if (restore) {
      // Undo skip on a set that had values: log them again through the same
      // path as the Log button (it also clears the skip), so the set comes
      // back exactly as it was, in the database too.
      preSkipLogsRef.current.delete(setNumber)
      setLocalLogs(prev => {
        const m = new Map(prev)
        m.set(setNumber, { ...restore, is_skipped: false })
        return m
      })
      onLogUpdate(exerciseId, setNumber, restore.weight_kg, restore.reps_completed, restore.steps_completed ?? null)
      setEditingSet(null)
      return
    }

    setLocalLogs(prev => {
      const m = new Map(prev)
      const cur = prev.get(setNumber)
      m.set(setNumber, skipped
        ? { set_number: setNumber, weight_kg: null, reps_completed: null, steps_completed: null, is_skipped: true }
        : {
            set_number: setNumber,
            weight_kg: cur?.weight_kg ?? null,
            reps_completed: cur?.reps_completed ?? null,
            steps_completed: cur?.steps_completed ?? null,
            is_skipped: false,
          })
      return m
    })
    onSetSkipToggle(exerciseId, setNumber, skipped)
    // Skipping moves on to the next open set; undoing keeps this set open
    // so it can be logged straight away.
    setEditingSet(skipped ? null : setNumber)
  }

  const clearDrafts = (setNumbers: number[]) => {
    setDrafts(prev => {
      if (!setNumbers.some(n => prev.has(n))) return prev
      const m = new Map(prev)
      setNumbers.forEach(n => m.delete(n))
      return m
    })
  }

  const isStepsExercise = isStepsExerciseName(currentExerciseName)
  const isCardioExercise = isCardioExerciseFor(sets, currentExerciseName)

  // Get previous set's logged values to pre-fill the set entry boxes.
  // Priority order:
  //   1. This set's own log (re-editing)
  //   2. The prior set in THIS session (most common — matches muscle memory)
  //   3. Any earlier set in THIS session (fallback for gaps)
  //   4. Last week's data for THE SAME set_number (previousLogs, keyed by
  //      exercise name — swap-aware in WorkoutClient.loadPreviousLogs).
  //      This is what "carries last week's weight forward". Client
  //      report 2026-08-23: "no weights from last week carried over to the
  //      current week" — this was the missing piece.
  //   5. Any last-week set_number's data as a final fallback (e.g. if this
  //      week has more sets than last week, use last week's final set).
  const getPreviousSetValues = (setNumber: number) => {
    if (!setNumber) return null

    // 1. Current set (if re-editing)
    const currentLog = localLogs.get(setNumber)
    if (currentLog && (currentLog.weight_kg !== null || currentLog.reps_completed !== null || currentLog.steps_completed !== null)) {
      return currentLog
    }

    // 2. Prior set in this session
    if (setNumber > 1) {
      const prevLog = localLogs.get(setNumber - 1)
      if (prevLog && (prevLog.weight_kg !== null || prevLog.reps_completed !== null || prevLog.steps_completed !== null)) {
        return prevLog
      }
    }

    // 3. Any earlier set in this session, most-recent first
    for (let i = setNumber - 1; i >= 1; i--) {
      const log = localLogs.get(i)
      if (log && (log.weight_kg !== null || log.reps_completed !== null || log.steps_completed !== null)) {
        return log
      }
    }

    // 4. Last week's SAME set_number
    const historicalSameSet = previousLogs.find(p => p.set_number === setNumber)
    if (historicalSameSet && (historicalSameSet.weight_kg !== null || historicalSameSet.reps_completed !== null)) {
      return {
        weight_kg: historicalSameSet.weight_kg,
        reps_completed: historicalSameSet.reps_completed,
        steps_completed: null,
      }
    }

    // 5. Last week's LAST set (final fallback so a new set 4 gets last
    //    week's set 3 weight when last week only did 3 sets)
    if (previousLogs.length > 0) {
      const sortedByNumber = [...previousLogs].sort((a, b) => b.set_number - a.set_number)
      const withValue = sortedByNumber.find(p => p.weight_kg !== null || p.reps_completed !== null)
      if (withValue) {
        return {
          weight_kg: withValue.weight_kg,
          reps_completed: withValue.reps_completed,
          steps_completed: null,
        }
      }
    }

    return null
  }

  // Box prefill: getPreviousSetValues, so repeating a set is one tap. A
  // bodyweight set (logged as 0 kg) leaves the weight box empty. With no
  // history at all, fall back to the coach's calculated weight and the low
  // end of the rep target, the same defaults the old wheel picker used.
  const draftDefaults = (setNumber: number): SetDraft => {
    const prev = getPreviousSetValues(setNumber)
    const target = sets.find(s => s.set_number === setNumber)?.reps || ''
    const targetLead = target.match(/^(\d+)/)?.[1] ?? ''
    const prevWeight = prev?.weight_kg
    let weight = ''
    if (prevWeight !== null && prevWeight !== undefined && prevWeight > 0) weight = String(prevWeight)
    else if (!prev && calculatedWeight) weight = String(calculatedWeight)
    return {
      setNumber,
      weight,
      reps: prev?.reps_completed !== null && prev?.reps_completed !== undefined ? String(prev.reps_completed) : targetLead,
      steps: prev?.steps_completed !== null && prev?.steps_completed !== undefined ? String(prev.steps_completed) : targetLead,
    }
  }

  // What one set's boxes hold: typed values where the client typed, the
  // prefill everywhere else, parsed and checked.
  const resolveEntry = (setNumber: number) => {
    const edits = drafts.get(setNumber)
    const defaults = draftDefaults(setNumber)
    const values: SetDraft = {
      setNumber,
      weight: edits?.weight ?? defaults.weight,
      reps: edits?.reps ?? defaults.reps,
      steps: edits?.steps ?? defaults.steps,
    }
    const weight = parseWeight(values.weight)
    const reps = parseWhole(values.reps, MAX_REPS)
    const steps = parseWhole(values.steps, MAX_STEPS)
    const canLog = isStepsExercise ? steps.valid : weight.valid && reps.valid
    return { values, edits, weight, reps, steps, canLog }
  }

  // Sets the client typed into but hasn't logged: a set with typed values
  // that isn't logged, or a logged set whose typed values differ from what
  // was logged. A prefill nobody touched doesn't count. A skipped exercise
  // has nothing to log.
  const unloggedDrafts = (skip || isCardioExercise)
    ? []
    : sets.flatMap(set => {
        const n = set.set_number
        if (!drafts.has(n)) return []
        const entry = resolveEntry(n)
        const log = localLogs.get(n)
        if (log && isSetLogged(log, isStepsExercise) && entry.canLog) {
          const unchanged = isStepsExercise
            ? log.steps_completed === entry.steps.value
            : (log.weight_kg ?? 0) === (entry.weight.value ?? 0) && log.reps_completed === entry.reps.value
          if (unchanged) return []
        }
        return [{ setNumber: n, canLog: entry.canLog, entry }]
      })

  // Log every typed set that can be logged, through the same commit the Log
  // button uses. Called from the finish prompt in CompleteWorkoutButton.
  const logUnloggedDrafts = () => {
    const logged: number[] = []
    for (const d of unloggedDrafts) {
      if (!d.canLog) continue
      if (isStepsExercise) commitSet(d.setNumber, null, null, d.entry.steps.value, true)
      else commitSet(d.setNumber, d.entry.weight.value ?? 0, d.entry.reps.value, undefined, true)
      logged.push(d.setNumber)
    }
    if (logged.length === 0) return
    clearDrafts(logged)
    if (editingSet !== null && logged.includes(editingSet)) setEditingSet(null)
  }

  // Open this card on a set and bring it into view.
  const revealSet = (setNumber: number) => {
    setUserExpanded(true)
    setEditingSet(setNumber)
    requestAnimationFrame(() => {
      document.getElementById(`exercise-${exerciseId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  // Keep this card's entry in the unlogged-drafts registry current. Runs
  // after every render so the functions it hands over always see the latest
  // state; the cleanup drops the entry when the card unmounts.
  useEffect(() => {
    if (!unloggedDraftRegistry || unloggedDrafts.length === 0) return
    unloggedDraftRegistry.set(exerciseId, {
      order: index,
      exerciseName: currentExerciseName,
      sets: unloggedDrafts.map(d => ({ setNumber: d.setNumber, canLog: d.canLog })),
      logAll: logUnloggedDrafts,
      reveal: revealSet,
    })
    return () => unloggedDraftRegistry.set(exerciseId, null)
  })

  const handleExerciseSwap = async (newExerciseName: string, isCustom: boolean, customExerciseId?: string) => {
    if (!clientId) return

    // Optimistically flip the UI so the user sees the swap immediately.
    setCurrentExerciseName(newExerciseName)
    setShowSwapModal(false)
    if (onExerciseSwap) onExerciseSwap(exerciseId, newExerciseName, isCustom)

    // Audit log — independent of session persistence.
    supabase
      .from('exercise_substitutions')
      .insert({
        original_exercise_id: workoutExerciseId || null,
        original_exercise_name: exerciseName,
        substituted_exercise_name: newExerciseName,
        is_custom: isCustom,
        custom_exercise_id: customExerciseId || null,
      })
      .then(({ error }) => {
        if (error) console.error('[swap] audit-log insert failed:', error)
      })

    // Persist the per-session swap so it survives a page reload, even if
    // no sets are logged afterward. Without this, the swap only survived
    // if at least one set_log got written carrying swapped_exercise_name.
    if (workoutId && scheduledDate && workoutExerciseId) {
      try {
        const res = await fetch('/api/workouts/swap-exercise', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workoutId,
            scheduledDate,
            workoutExerciseId,
            substitutedExerciseName: newExerciseName,
            isCustom,
            customExerciseId: customExerciseId || null,
          }),
        })
        if (!res.ok) {
          console.error('[swap] persist failed:', await res.text())
        }
      } catch (e) {
        console.error('[swap] persist threw:', e)
      }
    }
  }

  const formatIntensity = (type: string, value: string) => {
    switch (type) {
      case 'rir': return `${value} RIR`
      case 'rpe': return `RPE ${value}`
      case 'percentage': return `${value}%`
      case 'time': return `${value}s`
      case 'failure': return 'to failure'
      default: return value
    }
  }

  // Exercise history drawer: last 5 sessions, fetched on first open.
  const toggleHistory = async () => {
    const next = !historyOpen
    setHistoryOpen(next)
    if (next && !historyLoaded) {
      setHistoryLoading(true)
      try {
        const res = await fetch(
          `/api/exercise-history?exercise=${encodeURIComponent(currentExerciseName)}&limit=5`
        )
        if (res.ok) {
          const json = await res.json()
          setHistorySessions(json.sessions || [])
        }
      } catch {
        // silent; drawer just shows empty
      }
      setHistoryLoaded(true)
      setHistoryLoading(false)
    }
  }

  // ---------- Skip handlers ----------
  const handleConfirmSkip = async (next: SkipState) => {
    if (!workoutId || !scheduledDate || !workoutExerciseId) {
      console.warn('[skip] missing workoutId/scheduledDate/workoutExerciseId — cannot persist skip')
      return
    }
    setSkipSubmitting(true)
    try {
      const res = await fetch('/api/workouts/skip-exercise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workoutId,
          scheduledDate,
          workoutExerciseId,
          exerciseName: currentExerciseName,
          reasonCategory: next.reasonCategory,
          reasonDetails: next.reasonDetails,
        }),
      })
      if (!res.ok) throw new Error('skip failed')
      setSkip(next)
      onSkipChange?.(exerciseId, next)
      setShowSkipModal(false)
    } catch (e) {
      console.error('[skip] save failed:', e)
      alert('Could not save skip. Please try again.')
    } finally {
      setSkipSubmitting(false)
    }
  }

  const handleUndoSkip = async () => {
    if (!workoutId || !scheduledDate || !workoutExerciseId) return
    setSkipSubmitting(true)
    try {
      const res = await fetch('/api/workouts/skip-exercise', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workoutId, scheduledDate, workoutExerciseId }),
      })
      if (!res.ok) throw new Error('undo skip failed')
      setSkip(null)
      onSkipChange?.(exerciseId, null)
    } catch (e) {
      console.error('[skip] undo failed:', e)
      // Say so, the same as a failed skip: the card staying skipped with no
      // word read as Undo not working.
      hapticNotify('error')
      alert('Could not undo the skip. Check your connection and try again.')
    } finally {
      setSkipSubmitting(false)
    }
  }

  // Skipped card — compact, distinct, with undo. Bypasses the normal sets UI.
  if (skip) {
    const categoryLabel =
      skip.reasonCategory === 'time'
        ? 'short on time'
        : skip.reasonCategory
        ? skip.reasonCategory
        : null
    return (
      <>
        <div id={`exercise-${exerciseId}`} className="scroll-mt-4">
          <div className="bg-white/[0.075] rounded-3xl px-5 py-3.5 flex items-center gap-3">
            <Ban className="w-5 h-5 text-orange-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <h3 className="text-[15px] text-zinc-400 line-through decoration-zinc-600 break-words leading-snug">
                {currentExerciseName}
              </h3>
              <p className="text-[13px] mt-0.5">
                <span className="text-orange-400">Skipped</span>
                {categoryLabel && <span className="text-zinc-500">, {categoryLabel}</span>}
              </p>
              {skip.reasonDetails && (
                <p className="text-[13px] text-zinc-500 italic mt-0.5 break-words">{skip.reasonDetails}</p>
              )}
            </div>
            <button
              onClick={handleUndoSkip}
              disabled={skipSubmitting}
              className={`${PILL} text-zinc-300 shrink-0 disabled:opacity-50`}
              aria-label="Undo skip"
            >
              {skipSubmitting ? <Loader2 className="w-[15px] h-[15px] animate-spin" /> : <RotateCcw className="w-[15px] h-[15px]" />}
              Undo
            </button>
          </div>
        </div>

        {showSkipModal && (
          <SkipExerciseModal
            exerciseName={currentExerciseName}
            initial={skip}
            submitting={skipSubmitting}
            onConfirm={handleConfirmSkip}
            onClose={() => setShowSkipModal(false)}
          />
        )}
      </>
    )
  }

  // ---------- Derived set state ----------
  const isSwapped = currentExerciseName !== exerciseName
  const setIsDone = (setNumber: number) => {
    const log = localLogs.get(setNumber)
    return log?.is_skipped === true || isSetLogged(log, isStepsExercise)
  }
  const doneCount = isCardioExercise ? 0 : sets.filter(s => setIsDone(s.set_number)).length
  const cardioDone = isCardioExercise && !!localLogs.get(1)?.reps_completed
  // No sets means nothing to log, so it counts as done (same rule as
  // isExerciseComplete, which moves focus past it).
  const allDone = isCardioExercise ? cardioDone : doneCount === sets.length

  // Do the sets differ (pyramids, per-set RPE)? Then each set shows its own
  // target; otherwise the line under the name covers them all.
  const setsVary = sets.some(s =>
    s.reps !== sets[0]?.reps ||
    s.intensity_type !== sets[0]?.intensity_type ||
    s.intensity_value !== sets[0]?.intensity_value
  )
  const setTarget = (set: ExerciseSet) => {
    if (isStepsExercise) return set.reps ? `${set.reps} steps` : ''
    const reps = set.reps ? `${set.reps} reps` : ''
    if (!setsVary) return reps
    const intensity = set.intensity_value || set.intensity_type === 'failure'
      ? formatIntensity(set.intensity_type, set.intensity_value)
      : ''
    return [reps, intensity].filter(Boolean).join(', ')
  }

  // Targets in plain words, e.g. "3 sets of 6-10, 1-2 RIR".
  const targetsLine = (() => {
    if (isCardioExercise) {
      const first = sets[0]
      const parts: string[] = []
      if (first?.cardio_value) parts.push(`${first.cardio_value} ${first.cardio_unit || 'min'}`)
      if (first?.heart_rate_zone) parts.push(first.heart_rate_zone)
      return parts.length > 0 ? parts.join(', ') : 'Mark it complete when you finish'
    }
    const n = sets.length
    if (n === 0) return null
    const setWord = n === 1 ? 'set' : 'sets'
    const firstReps = sets[0].reps
    const sameReps = sets.every(s => s.reps === firstReps)
    if (isStepsExercise) {
      return sameReps && firstReps ? `${n} ${setWord} of ${firstReps} steps` : `${n} ${setWord}`
    }
    const repsPart = sameReps
      ? (firstReps ? `${n} ${setWord} of ${firstReps}` : `${n} ${setWord}`)
      : `${n} ${setWord}: ${sets.map(s => s.reps || '-').join(', ')}`
    const intensity = intensitySummary === 'To Failure' ? 'to failure' : intensitySummary
    return intensity ? `${repsPart}, ${intensity}` : repsPart
  })()

  // Right side of the compact row, e.g. "3 × 8-12".
  const compactSummary = (() => {
    if (isCardioExercise) {
      return sets[0]?.cardio_value ? `${sets[0].cardio_value} ${sets[0].cardio_unit || 'min'}` : ''
    }
    if (isStepsExercise) return sets[0]?.reps ? `${sets[0].reps} steps` : ''
    return `${sets.length} × ${sets[0]?.reps || '-'}`
  })()

  const formatLoggedSet = (log: SetLog) => {
    if (isStepsExercise) return `${(log.steps_completed ?? 0).toLocaleString()} steps`
    const reps = log.reps_completed ?? 0
    if (log.weight_kg && log.weight_kg > 0) return `${log.weight_kg} kg × ${reps}`
    return `${reps} reps`
  }

  // "Last week" for the same set, else the coach's calculated weight.
  const entryHint = (setNumber: number) => {
    if (isStepsExercise) return null
    const prev = previousLogs.find(p => p.set_number === setNumber)
    if (prev && prev.weight_kg && prev.weight_kg > 0) {
      return `Last week ${prev.weight_kg} kg${prev.reps_completed !== null && prev.reps_completed !== undefined ? ` × ${prev.reps_completed}` : ''}`
    }
    if (prev && prev.reps_completed) return `Last week ${prev.reps_completed} reps`
    if (calculatedWeight) return `Suggested ${calculatedWeight} kg`
    return null
  }

  // Which set has the entry boxes: the one the client tapped, else the
  // first set that is neither logged nor skipped.
  const firstOpenSet = isCardioExercise
    ? null
    : (sets.find(s => !setIsDone(s.set_number))?.set_number ?? null)
  const activeSetNumber = editingSet !== null && sets.some(s => s.set_number === editingSet)
    ? editingSet
    : firstOpenSet

  // The active set's boxes: typed values plus the prefill (draftDefaults,
  // above) for any box not typed in.
  const activeEntry = activeSetNumber === null ? null : resolveEntry(activeSetNumber)
  const canLog = !!activeEntry && activeEntry.canLog
  let entryError: string | null = null
  if (activeEntry) {
    if (isStepsExercise) {
      if (activeEntry.values.steps.trim() !== '' && !activeEntry.steps.valid) entryError = 'Steps must be 100,000 or less'
    } else if (!activeEntry.weight.valid) {
      entryError = 'Enter a weight from 0 to 1000 kg'
    } else if (activeEntry.values.reps.trim() !== '' && !activeEntry.reps.valid) {
      entryError = 'Enter reps from 0 to 1000'
    }
  }

  const updateDraft = (field: DraftField, value: string) => {
    if (activeSetNumber === null) return
    const pattern = field === 'weight' ? WEIGHT_PATTERN : field === 'reps' ? REPS_PATTERN : STEPS_PATTERN
    if (!pattern.test(value)) return
    const n = activeSetNumber
    setDrafts(prev => {
      const m = new Map(prev)
      m.set(n, { ...prev.get(n), [field]: value })
      return m
    })
  }

  const handleLogSet = (setNumber: number) => {
    if (!activeEntry || activeSetNumber !== setNumber || !canLog) return
    const active = document.activeElement
    const wasTyping = active instanceof HTMLInputElement && !!entryRef.current?.contains(active)

    // Same values the wheel picker handed over: an empty weight logs as 0.
    if (isStepsExercise) commitSet(setNumber, null, null, activeEntry.steps.value)
    else commitSet(setNumber, activeEntry.weight.value ?? 0, activeEntry.reps.value)

    if (wasTyping) {
      // The keyboard is up, so carry it to the next set's first box. Render
      // the next set inside this tap (flushSync) so iOS lets the focus move
      // without dropping the keyboard. No next set: put the keyboard away.
      flushSync(() => {
        clearDrafts([setNumber])
        setEditingSet(null)
      })
      const next = isStepsExercise ? stepsInputRef.current : weightInputRef.current
      if (next && next.isConnected) next.focus()
      else if (active instanceof HTMLElement) active.blur()
    } else {
      clearDrafts([setNumber])
      setEditingSet(null)
    }
  }

  // A set row's typed-but-not-logged values, in the same words as a logged set.
  const unloggedBySet = new Map(unloggedDrafts.map(d => [d.setNumber, d]))
  const formatDraft = (d: (typeof unloggedDrafts)[number]) => {
    if (!d.canLog) return 'Not finished'
    if (isStepsExercise) return `${(d.entry.steps.value ?? 0).toLocaleString()} steps`
    const w = d.entry.weight.value ?? 0
    return w > 0 ? `${w} kg × ${d.entry.reps.value}` : `${d.entry.reps.value} reps`
  }

  // Cardio: one "Mark complete" for the whole exercise, stored as set 1
  // with reps 1. Tapping again clears it.
  const toggleCardioComplete = () => {
    const log = localLogs.get(1)
    const newValue = log?.reps_completed ? null : 1
    setLocalLogs(prev => {
      const newMap = new Map(prev)
      newMap.set(1, { set_number: 1, weight_kg: null, reps_completed: newValue })
      return newMap
    })
    onLogUpdate(exerciseId, 1, null, newValue)
    if (newValue) hapticImpact('light')
  }

  // ---------- Set rows ----------
  const renderActiveSet = (set: ExerciseSet) => {
    const n = set.set_number
    const log = localLogs.get(n)
    const skippedActive = log?.is_skipped === true
    const editingLogged = isSetLogged(log, isStepsExercise)
    const hint = entryHint(n)
    const perSetTarget = setsVary ? setTarget(set) : null
    const showCancel = editingSet !== null && editingSet !== firstOpenSet
    const entry = activeEntry ?? resolveEntry(n)
    const draftValues = entry.values
    // A box shows white once typed in; a prefill nobody touched stays dimmed.
    const typed = (field: DraftField) => entry.edits?.[field] !== undefined

    return (
      <div key={n} ref={entryRef} className="py-4 border-b border-white/10 last:border-b-0">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15px] font-semibold text-white shrink-0">
            Set {n}
            {skippedActive && <span className="ml-2 text-[13px] font-medium text-orange-400">Skipped</span>}
            {!skippedActive && perSetTarget && <span className="ml-2 text-[13px] font-normal text-zinc-500">{perSetTarget}</span>}
          </span>
          {hint && <span className="text-[13px] text-zinc-500 tabular-nums truncate">{hint}</span>}
        </div>

        {/* On a laptop the Log button sits beside the boxes. */}
        <div className="mt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-2.5">
        <div className="flex gap-2.5">
          {isStepsExercise ? (
            <EntryBox
              inputRef={stepsInputRef}
              value={draftValues.steps}
              unit="steps"
              label={`Set ${n} steps`}
              inputMode="numeric"
              enterKeyHint="done"
              dimmed={!typed('steps')}
              onChange={(v) => updateDraft('steps', v)}
              onEnter={() => handleLogSet(n)}
            />
          ) : (
            <>
              <EntryBox
                inputRef={weightInputRef}
                value={draftValues.weight}
                unit="kg"
                label={`Set ${n} weight in kg`}
                inputMode="decimal"
                enterKeyHint="next"
                dimmed={!typed('weight')}
                onChange={(v) => updateDraft('weight', v)}
                onEnter={() => repsInputRef.current?.focus()}
              />
              <EntryBox
                inputRef={repsInputRef}
                value={draftValues.reps}
                unit="reps"
                label={`Set ${n} reps`}
                inputMode="numeric"
                enterKeyHint="done"
                dimmed={!typed('reps')}
                onChange={(v) => updateDraft('reps', v)}
                onEnter={() => handleLogSet(n)}
              />
            </>
          )}
        </div>

        {entryError && <p className="text-[13px] text-zinc-400 mt-2 lg:row-start-2 lg:col-span-2">{entryError}</p>}

        <button
          type="button"
          // Keep focus in the box being typed in (desktop and Android move
          // focus to the button on press), so Log can carry the keyboard on
          // to the next set.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleLogSet(n)}
          disabled={!canLog}
          // Logging buzzes on its own (stronger for a session best).
          data-haptic="off"
          className={`${PRIMARY_BUTTON} mt-4 lg:row-start-1 lg:col-start-2 lg:mt-0 lg:w-auto lg:h-auto lg:px-12`}
        >
          {editingLogged ? `Update set ${n}` : `Log set ${n}`}
        </button>
        </div>

        {(onSetSkipToggle || showCancel) && (
          <div className="flex items-center justify-between mt-1.5 -mb-2">
            {onSetSkipToggle ? (
              <button
                type="button"
                onClick={() => toggleSetSkip(n, !skippedActive)}
                className="h-10 px-1 text-[13.5px] font-medium text-zinc-400 active:text-white"
              >
                {skippedActive ? 'Undo skip' : 'Skip set'}
              </button>
            ) : <span />}
            {showCancel && (
              <button
                type="button"
                onClick={() => {
                  // Cancel throws away what was typed on this set.
                  clearDrafts([n])
                  setEditingSet(null)
                }}
                className="h-10 px-1 text-[13.5px] font-medium text-zinc-400 active:text-white"
              >
                Cancel
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderSetRow = (set: ExerciseSet) => {
    const n = set.set_number
    const log = localLogs.get(n)
    const skipped = log?.is_skipped === true
    const logged = isSetLogged(log, isStepsExercise)
    // Typed here but not logged (or, on a logged set, changed but not
    // updated). Shown so the client can see it is still waiting.
    const unlogged = unloggedBySet.get(n)
    return (
      <button
        key={n}
        type="button"
        // Switching sets keeps what was typed here; coming back restores it.
        onClick={() => setEditingSet(n)}
        className="w-full flex items-center gap-3 py-3 text-left border-b border-white/10 last:border-b-0"
        aria-label={logged ? `Edit set ${n}` : skipped ? `Set ${n}, skipped` : `Log set ${n}`}
      >
        <span className="w-12 shrink-0 text-[13px] text-zinc-500">Set {n}</span>
        {unlogged && !logged ? (
          <span className="flex-1 min-w-0 text-[17px] font-semibold text-zinc-400 tabular-nums">{formatDraft(unlogged)}</span>
        ) : skipped ? (
          <span className="flex-1 min-w-0 text-[15px] font-medium text-orange-400">Skipped</span>
        ) : logged && log ? (
          <span className="flex-1 min-w-0 text-[17px] font-semibold text-white tabular-nums">{formatLoggedSet(log)}</span>
        ) : (
          <span className="flex-1 min-w-0 text-[15px] text-zinc-500">{setTarget(set) || 'Not logged yet'}</span>
        )}
        {unlogged ? (
          <span className="text-[13px] font-medium text-yellow-400 shrink-0">{logged ? 'Not updated' : 'Not logged'}</span>
        ) : skipped ? (
          <Ban className="w-5 h-5 text-orange-400 shrink-0" />
        ) : logged ? (
          <CircleCheck className="w-[22px] h-[22px] text-yellow-400 shrink-0" />
        ) : null}
      </button>
    )
  }

  const pillIcon = 'w-[15px] h-[15px]'
  const partial = !allDone && doneCount > 0

  return (
    <>
      <div id={`exercise-${exerciseId}`} className="scroll-mt-4">
        {expanded ? (
          <div className="pt-3 pb-2">
            {/* Focus header: name, targets in plain words, actions */}
            <div className="px-1">
              <button
                type="button"
                onClick={() => setUserExpanded(false)}
                className="w-full flex items-start justify-between gap-3 text-left"
                aria-expanded="true"
              >
                <h3 className="min-w-0 text-[27px] font-bold tracking-[-0.02em] leading-[1.15] text-white break-words">
                  {currentExerciseName}
                </h3>
                <ChevronUp className="w-5 h-5 text-zinc-500 shrink-0 mt-1.5" aria-hidden="true" />
              </button>
              {targetsLine && <p className="text-[15px] text-zinc-400 mt-2">{targetsLine}</p>}
              {(isSwapped || supersetGroup) && (
                <p className="text-[13px] text-zinc-500 mt-1">
                  {isSwapped && `Swapped from ${exerciseName}`}
                  {isSwapped && supersetGroup && ' · '}
                  {supersetGroup && `Superset ${supersetGroup}`}
                </p>
              )}
              {notes && <p className="text-[14px] text-zinc-500 mt-2 whitespace-pre-wrap">{notes}</p>}

              <div className="flex flex-wrap gap-2 mt-4">
                <TutorialModal
                  variant="pill"
                  exerciseName={currentExerciseName}
                  videoUrl={tutorialUrl}
                  steps={tutorialSteps}
                />
                <button
                  type="button"
                  onClick={() => setShowSwapModal(true)}
                  className={`${PILL} text-zinc-300`}
                  title="Swap this exercise for another"
                >
                  <ArrowLeftRight className={pillIcon} />
                  Swap
                </button>
                <button
                  type="button"
                  onClick={toggleHistory}
                  className={`${PILL} ${historyOpen ? 'text-yellow-400' : 'text-zinc-300'}`}
                  title="Your past sessions of this exercise"
                  aria-expanded={historyOpen}
                >
                  <History className={pillIcon} />
                  History
                </button>
              </div>
            </div>

            {/* Exercise history drawer */}
            {historyOpen && (
              <div className="bg-white/[0.075] rounded-3xl mt-4 px-[18px] py-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[15px] font-semibold text-white">Last sessions</span>
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(false)}
                    className="w-8 h-8 -mr-2 rounded-full flex items-center justify-center text-zinc-500 hover:text-white"
                    aria-label="Close history"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {historyLoading ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />
                  </div>
                ) : historySessions.length === 0 ? (
                  <p className="text-[14px] text-zinc-500 py-2">
                    No previous sessions logged for this exercise yet.
                  </p>
                ) : (
                  <div>
                    {historySessions.map((s) => {
                      const dateStr = s.date
                        ? new Date(s.date).toLocaleDateString(undefined, {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                          })
                        : 'Earlier'
                      const bestSet = s.sets.reduce(
                        (best, cur) =>
                          cur.weight * cur.reps > best.weight * best.reps ? cur : best,
                        s.sets[0]
                      )
                      return (
                        <div
                          key={s.workoutLogId}
                          className="flex items-center justify-between gap-3 py-2.5 border-b border-white/10 last:border-b-0"
                        >
                          <span className="text-[13px] text-zinc-400 flex-shrink-0 w-24">
                            {dateStr}
                          </span>
                          <div className="flex-1 flex flex-wrap gap-1.5 justify-end">
                            {s.sets.map((set) => (
                              <span
                                key={set.setNumber}
                                className={`px-2 py-0.5 rounded-full text-[13px] tabular-nums ${
                                  set === bestSet
                                    ? 'bg-yellow-400/15 text-yellow-400 font-semibold'
                                    : 'bg-white/10 text-zinc-300'
                                }`}
                              >
                                {set.weight}×{set.reps}
                              </span>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Sets */}
            {isCardioExercise ? (
              <div className="bg-white/[0.075] rounded-3xl mt-4 p-[18px]">
                {cardioDone ? (
                  <div className="flex items-center gap-3">
                    <CircleCheck className="w-[22px] h-[22px] text-yellow-400 shrink-0" />
                    <span className="flex-1 text-[17px] font-semibold text-white">Done</span>
                    <button
                      type="button"
                      onClick={toggleCardioComplete}
                      className={`${PILL} text-zinc-300`}
                    >
                      <RotateCcw className={pillIcon} />
                      Undo
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={toggleCardioComplete} data-haptic="off" className={`${PRIMARY_BUTTON} lg:w-fit lg:px-10`}>
                    Mark complete
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-white/[0.075] rounded-3xl mt-4 px-[18px] py-1.5">
                {sets.length === 0 ? (
                  <p className="py-3 text-[14px] text-zinc-500">Your coach hasn&apos;t added sets to this exercise yet.</p>
                ) : (
                  sets.map((set) =>
                    set.set_number === activeSetNumber ? renderActiveSet(set) : renderSetRow(set)
                  )
                )}
              </div>
            )}

            {/* Finished: one tap moves on to the next exercise. */}
            {allDone && nextExercise && (
              <button
                type="button"
                onClick={() => {
                  setUserExpanded(false)
                  openExercise(nextExercise.id)
                }}
                className={`${PRIMARY_BUTTON} mt-4 lg:w-fit lg:px-10`}
              >
                <span className="truncate">Next: {nextExercise.name}</span>
                <ChevronRight className="w-5 h-5 shrink-0" />
              </button>
            )}

            {/* Skipping the whole exercise lives under the sets, so the pill
                row stays at three and fits on one line on any phone. */}
            {!allDone && <div className="flex justify-center mt-2">
              <button
                type="button"
                onClick={() => setShowSkipModal(true)}
                className="h-10 px-3 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-zinc-500 active:text-white"
                title="Skip this exercise (e.g. injury, equipment, time)"
              >
                <Ban className="w-[14px] h-[14px]" />
                Skip exercise
              </button>
            </div>}
          </div>
        ) : (
          /* Compact row: done (yellow check, muted name) or still to do */
          <button
            type="button"
            onClick={() => setUserExpanded(true)}
            className="w-full min-h-[56px] bg-white/[0.075] rounded-3xl px-5 py-3.5 flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
            aria-expanded="false"
          >
            {allDone && <CircleCheck className="w-[22px] h-[22px] text-yellow-400 shrink-0" />}
            <span
              className={`flex-1 min-w-0 text-[15px] leading-snug line-clamp-2 break-words ${
                allDone ? 'text-zinc-400' : 'text-white font-medium'
              }`}
            >
              {currentExerciseName}
            </span>
            {partial ? (
              <span className="text-[13px] text-zinc-400 shrink-0 tabular-nums">
                {doneCount} of {sets.length} sets
              </span>
            ) : compactSummary ? (
              <span className="text-[13px] text-zinc-500 shrink-0 tabular-nums">{compactSummary}</span>
            ) : null}
          </button>
        )}
      </div>
      
      {/* Swap Exercise Modal */}
      {showSwapModal && clientId && (
        <SwapExerciseModal
          exerciseName={exerciseName}
          muscleGroup={muscleGroup}
          onSelect={handleExerciseSwap}
          onClose={() => setShowSwapModal(false)}
          clientId={clientId}
        />
      )}

      {/* Skip Exercise Modal */}
      {showSkipModal && (
        <SkipExerciseModal
          exerciseName={currentExerciseName}
          initial={skip}
          submitting={skipSubmitting}
          onConfirm={handleConfirmSkip}
          onClose={() => setShowSkipModal(false)}
        />
      )}
      
      {/* PR Celebration */}
      <PRCelebration
        isOpen={prCelebration.show}
        onClose={() => setPRCelebration({ show: false, weight: 0, reps: 0 })}
        exerciseName={currentExerciseName}
        weight={prCelebration.weight}
        reps={prCelebration.reps}
        previousBest={personalBest ? { weight: personalBest.weight_kg, reps: personalBest.reps } : undefined}
      />
    </>
  )
}

// Memoize: ExerciseCard re-renders often during an active workout as the
// parent state churns with debounced saves. Shallow prop equality is enough
// here because callbacks from WorkoutClient are already stable refs.
const ExerciseCard = memo(ExerciseCardInner)
export default ExerciseCard
