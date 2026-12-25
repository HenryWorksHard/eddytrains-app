'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/app/lib/supabase/client'
import { TrendingUp, Weight, Loader2, Edit2, Download } from 'lucide-react'
import { Empty, List, PILL, PILL_QUIET, Segments, SELECT, Stats } from '@/components/admin/ui'
import ExportProgressModal from './ExportProgressModal'
import UserProgressGallery from '../UserProgressGallery'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Area, AreaChart } from 'recharts'

interface ProgressTabProps {
  clientId: string
  clientName?: string
}

interface OneRMRecord {
  exercise_name: string
  weight_kg: number
  updated_at: string
}

interface Streak {
  current_streak: number
  longest_streak: number
  last_workout_date: string
}

interface ExerciseOption {
  id: string
  name: string
}

interface ProgressionPoint {
  date: string
  weight: number
  reps: number
}

type TonnagePeriod = 'day' | 'week' | 'month' | 'year'
type ProgressionPeriod = 'week' | 'month' | 'year'

export default function ProgressTab({ clientId, clientName = 'Client' }: ProgressTabProps) {
  const supabase = createClient()
  const [loading, setLoading] = useState(true)
  const [showExportModal, setShowExportModal] = useState(false)
  const [oneRMs, setOneRMs] = useState<OneRMRecord[]>([])
  const [streak, setStreak] = useState<Streak | null>(null)
  const [tonnage, setTonnage] = useState<number>(0)
  const [tonnagePeriod, setTonnagePeriod] = useState<TonnagePeriod>('week')
  const [loadingTonnage, setLoadingTonnage] = useState(false)
  const [editing1RM, setEditing1RM] = useState(false)
  const [saving1RM, setSaving1RM] = useState(false)
  const [editable1RMs, setEditable1RMs] = useState<{exercise_name: string, weight_kg: number}[]>([])
  
  // Exercise progression state
  const [exercises, setExercises] = useState<ExerciseOption[]>([])
  const [selectedExercise, setSelectedExercise] = useState<string>('')
  const [progressionPeriod, setProgressionPeriod] = useState<ProgressionPeriod>('month')
  const [progressionData, setProgressionData] = useState<ProgressionPoint[]>([])
  const [loadingProgression, setLoadingProgression] = useState(false)

  useEffect(() => {
    fetchProgressData()
    fetchExercises()
  }, [clientId])

  useEffect(() => {
    fetchTonnage(tonnagePeriod)
  }, [clientId, tonnagePeriod])

  useEffect(() => {
    if (selectedExercise) {
      fetchProgression(selectedExercise, progressionPeriod)
    }
  }, [selectedExercise, progressionPeriod])

  async function fetchProgressData() {
    setLoading(true)

    // Fetch 1RMs
    const { data: rmData } = await supabase
      .from('client_1rms')
      .select('exercise_name, weight_kg, updated_at')
      .eq('client_id', clientId)
      .order('weight_kg', { ascending: false })

    if (rmData) setOneRMs(rmData)

    // Fetch Streak via API (bypasses RLS)
    try {
      const streakResponse = await fetch(`/api/users/${clientId}/streak`)
      if (streakResponse.ok) {
        const { streak: streakData } = await streakResponse.json()
        if (streakData) setStreak(streakData)
      }
    } catch (err) {
      console.error('Failed to fetch streak:', err)
    }

    setLoading(false)
  }

  async function fetchTonnage(period: TonnagePeriod) {
    setLoadingTonnage(true)
    
    try {
      const response = await fetch(`/api/users/${clientId}/tonnage?period=${period}`)
      if (response.ok) {
        const { tonnage: tonnageData } = await response.json()
        setTonnage(tonnageData || 0)
      } else {
        setTonnage(0)
      }
    } catch (err) {
      console.error('Failed to fetch tonnage:', err)
      setTonnage(0)
    }

    setLoadingTonnage(false)
  }

  async function fetchExercises() {
    try {
      const response = await fetch(`/api/users/${clientId}/exercises`)
      if (response.ok) {
        const { exercises: exerciseList } = await response.json()
        setExercises(exerciseList || [])
        // Auto-select first exercise if available
        if (exerciseList && exerciseList.length > 0 && !selectedExercise) {
          setSelectedExercise(exerciseList[0].name)
        }
      }
    } catch (err) {
      console.error('Failed to fetch exercises:', err)
    }
  }

  async function fetchProgression(exerciseName: string, period: ProgressionPeriod) {
    setLoadingProgression(true)
    
    try {
      const response = await fetch(`/api/users/${clientId}/progression?exercise=${encodeURIComponent(exerciseName)}&period=${period}`)
      if (response.ok) {
        const { progression } = await response.json()
        setProgressionData(progression || [])
      } else {
        setProgressionData([])
      }
    } catch (err) {
      console.error('Failed to fetch progression:', err)
      setProgressionData([])
    }

    setLoadingProgression(false)
  }

  const startEditing1RM = () => {
    setEditable1RMs(oneRMs.map(rm => ({ exercise_name: rm.exercise_name, weight_kg: rm.weight_kg })))
    setEditing1RM(true)
  }

  const update1RM = (exercise: string, value: string) => {
    setEditable1RMs(prev => 
      prev.map(rm => 
        rm.exercise_name === exercise 
          ? { ...rm, weight_kg: parseFloat(value) || 0 }
          : rm
      )
    )
  }

  const save1RMs = async () => {
    setSaving1RM(true)
    
    for (const rm of editable1RMs) {
      await supabase
        .from('client_1rms')
        .upsert({
          client_id: clientId,
          exercise_name: rm.exercise_name,
          weight_kg: rm.weight_kg,
          updated_at: new Date().toISOString()
        }, { onConflict: 'client_id,exercise_name' })
    }

    // Refresh data
    const { data: rmData } = await supabase
      .from('client_1rms')
      .select('exercise_name, weight_kg, updated_at')
      .eq('client_id', clientId)
      .order('weight_kg', { ascending: false })
    if (rmData) setOneRMs(rmData)

    setSaving1RM(false)
    setEditing1RM(false)
  }

  const formatTonnage = (value: number) => {
    if (value >= 1000000) {
      return `${(value / 1000000).toFixed(1)}M`
    } else if (value >= 1000) {
      return `${(value / 1000).toFixed(1)}K`
    }
    return value.toString()
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-yellow-400 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-7">
      {/* Export Modal */}
      <ExportProgressModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        clientId={clientId}
        clientName={clientName}
      />

      <section>
        <div className="flex items-center justify-between gap-3 px-1 mb-3">
          <h2 className="text-[17px] font-semibold text-white">Streak</h2>
          <button type="button" onClick={() => setShowExportModal(true)} className={PILL_QUIET}>
            <Download className="w-4 h-4" />
            Export report
          </button>
        </div>
        <Stats
          items={[
            { value: streak?.current_streak ?? 0, label: 'Now' },
            { value: streak?.longest_streak ?? 0, label: 'Longest' },
            { value: streak?.last_workout_date ? new Date(streak.last_workout_date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'None', label: 'Last workout' },
          ]}
        />
      </section>

      <section>
        <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Weight lifted</h2>
        <div className="rounded-3xl bg-white/[0.075] p-4">
          <Segments
            label="Weight lifted over"
            value={tonnagePeriod}
            onChange={setTonnagePeriod}
            options={[{ value: 'day', label: 'Today' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]}
          />
          <p className={`text-[34px] font-bold tracking-tight text-white text-center tabular-nums mt-5 mb-2 transition-opacity ${loadingTonnage ? 'opacity-40' : ''}`}>{formatTonnage(tonnage)} kg</p>
        </div>
      </section>

      <section>
        <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Exercise progress</h2>
        <div className="rounded-3xl bg-white/[0.075] p-4">
          <div className="grid gap-3 sm:grid-cols-2 sm:items-center mb-5">
            <select value={selectedExercise} onChange={(e) => setSelectedExercise(e.target.value)} aria-label="Exercise" className={SELECT}>
              {exercises.length === 0 && <option value="">No exercises logged yet</option>}
              {exercises.map((exercise) => <option key={exercise.id} value={exercise.name}>{exercise.name}</option>)}
            </select>
            <Segments
              label="Progress over"
              value={progressionPeriod}
              onChange={setProgressionPeriod}
              options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]}
            />
          </div>
          {loadingProgression ? (
            <div className="h-64 flex items-center justify-center">
              <Loader2 className="w-8 h-8 animate-spin text-yellow-400" />
            </div>
          ) : progressionData.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={progressionData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorWeight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#facc15" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#facc15" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis 
                    dataKey="date" 
                    stroke="#71717a" 
                    fontSize={12}
                    tickFormatter={(value) => {
                      const date = new Date(value)
                      return `${date.getDate()}/${date.getMonth() + 1}`
                    }}
                  />
                  <YAxis 
                    stroke="#71717a" 
                    fontSize={12}
                    tickFormatter={(value) => `${value}kg`}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: 'rgba(24,24,24,0.94)',
                      border: 'none',
                      borderRadius: '16px',
                      color: '#fff'
                    }}
                    formatter={(value) => [`${value} kg`, 'Weight']}
                    labelFormatter={(label) => {
                      const date = new Date(label)
                      return date.toLocaleDateString()
                    }}
                  />
                  <Area 
                    type="monotone" 
                    dataKey="weight" 
                    stroke="#facc15" 
                    strokeWidth={2}
                    fill="url(#colorWeight)"
                    dot={{ fill: '#facc15', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, fill: '#facc15' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-zinc-500">
              <TrendingUp className="w-12 h-12 mb-2 text-yellow-400/30" />
              <p>No progression data yet</p>
              <p className="text-sm">Complete workouts to see your progress</p>
            </div>
          )}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between gap-3 px-1 mb-3 min-h-10">
          <h2 className="text-[17px] font-semibold text-white">One-rep maxes</h2>
          {editing1RM ? (
            <div className="flex gap-2">
              <button type="button" onClick={save1RMs} disabled={saving1RM} className={PILL}>{saving1RM ? 'Saving' : 'Save'}</button>
              <button type="button" onClick={() => setEditing1RM(false)} className={PILL_QUIET}>Cancel</button>
            </div>
          ) : oneRMs.length > 0 ? (
            <button type="button" onClick={startEditing1RM} className={PILL_QUIET}>
              <Edit2 className="w-4 h-4" />
              Edit
            </button>
          ) : null}
        </div>
        {oneRMs.length > 0 ? (
          <List>
            {(editing1RM ? editable1RMs : oneRMs).map((rm) => (
              <div key={rm.exercise_name} className="flex items-center gap-3 px-5 py-3 min-h-[60px]">
                <p className="flex-1 min-w-0 text-[15px] font-medium text-white break-words">{rm.exercise_name}</p>
                {editing1RM ? (
                  <label className="flex items-center gap-2 text-[15px] text-zinc-400">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={rm.weight_kg || ''}
                      onChange={(e) => update1RM(rm.exercise_name, e.target.value)}
                      aria-label={`${rm.exercise_name}, kg`}
                      className="w-24 h-10 rounded-2xl bg-white/[0.08] px-3 text-right text-[16px] font-semibold text-white tabular-nums outline-none focus:ring-1 focus:ring-yellow-400/60"
                    />
                    kg
                  </label>
                ) : (
                  <p className="text-[17px] font-bold text-white tabular-nums">{rm.weight_kg} kg</p>
                )}
              </div>
            ))}
          </List>
        ) : (
          <Empty icon={<Weight className="w-6 h-6" />} title="No maxes yet" detail="They fill in as the client logs workouts." />
        )}
      </section>

      <section>
        <h2 className="text-[17px] font-semibold text-white px-1 mb-3">Progress photos</h2>
        <UserProgressGallery userId={clientId} />
      </section>
    </div>
  )
}
