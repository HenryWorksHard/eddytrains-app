'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState } from 'react'
import { createClient } from '../lib/supabase/client'
import BackButton from '../components/BackButton'
import ProgressChart from '../components/ProgressChart'
import { ChevronDown, Info } from 'lucide-react'

interface OneRM {
  id?: string
  exercise_name: string
  weight_kg: number
}

interface ProgressDataPoint {
  date: string
  value: number
}

const COMMON_LIFTS = [
  'Squat',
  'Bench Press',
  'Deadlift',
  'Overhead Press',
  'Barbell Row',
  'Front Squat',
  'Romanian Deadlift',
  'Incline Bench Press'
]

// Every chart uses the one accent (yellow), so there is no per-lift colour map.

interface Props {
  initialOneRMs: OneRM[]
  progressData: Record<string, ProgressDataPoint[]>
}

export default function OneRMClient({ initialOneRMs, progressData }: Props) {
  const [showCharts, setShowCharts] = useState(true)
  // Merge with common lifts
  const existingMap = new Map(initialOneRMs.map(rm => [rm.exercise_name, rm]))
  const merged = COMMON_LIFTS.map(name => 
    existingMap.get(name) || { exercise_name: name, weight_kg: 0 }
  )
  // Add any custom lifts not in COMMON_LIFTS
  initialOneRMs.forEach(rm => {
    if (!COMMON_LIFTS.includes(rm.exercise_name)) {
      merged.push(rm)
    }
  })

  const [oneRMs, setOneRMs] = useState<OneRM[]>(merged)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const supabase = createClient()

  const updateValue = (exerciseName: string, value: number) => {
    setOneRMs(prev => prev.map(rm => 
      rm.exercise_name === exerciseName ? { ...rm, weight_kg: value } : rm
    ))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const user = await getVerifiedUser(supabase)
      if (!user) throw new Error('Not authenticated')

      // Save non-zero values
      const toSave = oneRMs.filter(rm => rm.weight_kg > 0)
      
      for (const rm of toSave) {
        // First check if exists
        const { data: existing } = await supabase
          .from('client_1rms')
          .select('id')
          .eq('client_id', user.id)
          .eq('exercise_name', rm.exercise_name)
          .single()
        
        if (existing) {
          const { error } = await supabase
            .from('client_1rms')
            .update({ weight_kg: rm.weight_kg, updated_at: new Date().toISOString() })
            .eq('id', existing.id)
          if (error) throw error
        } else {
          const { error } = await supabase
            .from('client_1rms')
            .insert({
              client_id: user.id,
              exercise_name: rm.exercise_name,
              weight_kg: rm.weight_kg
            })
          if (error) {
            console.error('Insert error:', error)
            throw error
          }
        }
      }

      // Delete zeroed ones that had values before
      const toDelete = oneRMs.filter(rm => rm.weight_kg === 0 && rm.id)
      for (const rm of toDelete) {
        await supabase
          .from('client_1rms')
          .delete()
          .eq('id', rm.id)
      }

      setEditing(false)
    } catch (err) {
      console.error('Failed to save:', err)
      alert('Failed to save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const pillButton = 'h-9 px-4 rounded-full bg-white/10 text-white text-[14px] font-medium active:scale-95 transition-transform disabled:opacity-50'
  const saveButton = 'h-9 px-4 rounded-full bg-yellow-400 text-black text-[14px] font-semibold active:scale-95 transition-transform disabled:opacity-50'

  return (
    <>
      {/* Header: round back button, then the title. No bar behind it. */}
      <header className="px-4 pt-2">
        <div className="h-10 flex items-center">
          <BackButton />
        </div>
        <div className="px-1 pt-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[26px] lg:text-[32px] font-bold tracking-tight text-white leading-tight">1RM tracking</h1>
            <p className="text-zinc-400 text-[15px] mt-0.5">Your one-rep maxes</p>
          </div>
          {editing ? (
            <div className="flex gap-2 shrink-0">
              <button
                onClick={() => setEditing(false)}
                className={pillButton}
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className={saveButton}
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setEditing(true)}
              className={`${pillButton} shrink-0`}
            >
              Edit
            </button>
          )}
        </div>
      </header>

      <main className="px-4 pt-5 pb-4">
        <p className="text-zinc-400 text-[15px] px-1 mb-5">
          Track your one-rep maxes to auto-calculate weights when programs use percentage-based intensity.
        </p>

        <div className="rounded-3xl bg-white/[0.075] divide-y divide-white/10 overflow-hidden">
          {oneRMs.map((rm) => (
            <div
              key={rm.exercise_name}
              className="flex items-center justify-between gap-3 px-5 min-h-[60px] py-3"
            >
              <p className={`min-w-0 text-[15px] font-medium break-words ${rm.weight_kg > 0 ? 'text-white' : 'text-zinc-500'}`}>
                {rm.exercise_name}
              </p>
              
              {editing ? (
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={rm.weight_kg || ''}
                    onChange={(e) => updateValue(rm.exercise_name, parseFloat(e.target.value) || 0)}
                    placeholder="0"
                    aria-label={`${rm.exercise_name} 1RM in kg`}
                    className="w-24 h-11 px-3 bg-white/10 rounded-2xl text-white text-right text-lg font-bold tabular-nums placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-yellow-400"
                  />
                  <span className="text-zinc-400 text-[15px]">kg</span>
                </div>
              ) : rm.weight_kg > 0 ? (
                <p className="text-xl font-bold text-white tabular-nums shrink-0">{rm.weight_kg} kg</p>
              ) : (
                <p className="text-[15px] text-zinc-500 shrink-0">Not set</p>
              )}
            </div>
          ))}
        </div>

        {/* Progress charts */}
        {Object.keys(progressData).length > 0 && (
          <div className="mt-8">
            <button
              onClick={() => setShowCharts(!showCharts)}
              aria-expanded={showCharts}
              className="flex items-center justify-between w-full px-1 mb-3"
            >
              <h2 className="text-[17px] font-semibold text-white">
                Progress charts
              </h2>
              <ChevronDown className={`w-5 h-5 text-zinc-500 transition-transform ${showCharts ? 'rotate-180' : ''}`} />
            </button>
            
            {showCharts && (
              <div className="space-y-3">
                {/* Main lifts first */}
                {COMMON_LIFTS
                  .filter(lift => progressData[lift]?.length >= 2)
                  .map(lift => (
                    <ProgressChart
                      key={lift}
                      data={progressData[lift]}
                      label={lift}
                    />
                  ))
                }
                
                {/* Other exercises */}
                {Object.keys(progressData)
                  .filter(ex => !COMMON_LIFTS.includes(ex) && progressData[ex].length >= 2)
                  .map(exercise => (
                    <ProgressChart
                      key={exercise}
                      data={progressData[exercise]}
                      label={exercise}
                    />
                  ))
                }
                
                {Object.values(progressData).every(d => d.length < 2) && (
                  <p className="text-zinc-500 text-[13px] text-center py-4">
                    Complete more workouts to see your progress!
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Info card */}
        <div className="mt-8 rounded-3xl bg-white/[0.075] p-5">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center flex-shrink-0 text-yellow-400">
              <Info className="w-5 h-5" />
            </span>
            <div>
              <p className="text-white font-semibold text-[15px]">How it works</p>
              <p className="text-zinc-400 text-[13.5px] mt-1 leading-relaxed">
                When your program says "75% intensity", we'll calculate the exact weight based on your 1RM. 
                For example, 75% of a 100kg squat = 75kg.
              </p>
            </div>
          </div>
        </div>
      </main>
    </>
  )
}
