'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '../../lib/supabase/client'
import BottomNav from '../../components/BottomNav'
import { ChevronDown, ChevronLeft, Save } from 'lucide-react'
import Link from 'next/link'
import LoadingFrame from '@/components/skeletons/LoadingFrame'

interface CalcData {
  height_cm: number
  weight_kg: number
  age: number
  gender: 'male' | 'female'
  activity_level: 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active'
  goal: 'lose' | 'maintain' | 'gain'
}

interface Macros {
  calories: number
  protein: number
  carbs: number
  fats: number
}

const ACTIVITY_MULTIPLIERS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
}

const GOAL_ADJUSTMENTS = {
  lose: -500,
  maintain: 0,
  gain: 500,
}

function calculateMacros(data: CalcData): Macros {
  // Mifflin-St Jeor equation for BMR
  let bmr: number
  if (data.gender === 'male') {
    bmr = 10 * data.weight_kg + 6.25 * data.height_cm - 5 * data.age + 5
  } else {
    bmr = 10 * data.weight_kg + 6.25 * data.height_cm - 5 * data.age - 161
  }

  // Apply activity multiplier
  const tdee = bmr * ACTIVITY_MULTIPLIERS[data.activity_level]

  // Apply goal adjustment
  const calories = Math.round(tdee + GOAL_ADJUSTMENTS[data.goal])

  // Calculate macros (protein: 2g/kg, fats: 25%, rest carbs)
  const protein = Math.round(data.weight_kg * 2)
  const proteinCals = protein * 4
  const fatCals = calories * 0.25
  const fats = Math.round(fatCals / 9)
  const carbCals = calories - proteinCals - fatCals
  const carbs = Math.round(carbCals / 4)

  return { calories, protein, carbs, fats }
}

export default function NutritionCalculatorPage() {
  const router = useRouter()
  const supabase = createClient()
  
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [existingPlan, setExistingPlan] = useState<any>(null)
  const [calcData, setCalcData] = useState<CalcData>({
    height_cm: 175,
    weight_kg: 75,
    age: 30,
    gender: 'male',
    activity_level: 'moderate',
    goal: 'maintain',
  })
  const [macros, setMacros] = useState<Macros | null>(null)

  useEffect(() => {
    checkAccess()
  }, [])

  useEffect(() => {
    // Recalculate macros when inputs change
    const newMacros = calculateMacros(calcData)
    setMacros(newMacros)
  }, [calcData])

  async function checkAccess() {
    const user = await getVerifiedUser(supabase)
    if (!user) {
      router.push('/login')
      return
    }

    // Check nutrition access
    const { data: profile } = await supabase
      .from('profiles')
      .select('can_access_nutrition')
      .eq('id', user.id)
      .single()

    if (!profile?.can_access_nutrition) {
      router.push('/nutrition')
      return
    }

    // Check for existing client-created plan
    const { data: existing } = await supabase
      .from('client_nutrition')
      .select('*')
      .eq('client_id', user.id)
      .eq('created_by_type', 'client')
      .single()

    if (existing) {
      setExistingPlan(existing)
      // Pre-fill with existing values
      setCalcData({
        height_cm: existing.calc_height_cm || 175,
        weight_kg: existing.calc_weight_kg || 75,
        age: existing.calc_age || 30,
        gender: existing.calc_gender || 'male',
        activity_level: existing.calc_activity_level || 'moderate',
        goal: existing.calc_goal || 'maintain',
      })
    }

    setLoading(false)
  }

  async function savePlan() {
    setSaving(true)
    const user = await getVerifiedUser(supabase)
    if (!user || !macros) return

    const planData = {
      client_id: user.id,
      custom_calories: macros.calories,
      custom_protein: macros.protein,
      custom_carbs: macros.carbs,
      custom_fats: macros.fats,
      calc_height_cm: calcData.height_cm,
      calc_weight_kg: calcData.weight_kg,
      calc_age: calcData.age,
      calc_gender: calcData.gender,
      calc_activity_level: calcData.activity_level,
      calc_goal: calcData.goal,
      created_by_type: 'client',
      created_by_id: user.id,
      is_active: true,
    }

    if (existingPlan) {
      // Update existing
      await supabase
        .from('client_nutrition')
        .update(planData)
        .eq('id', existingPlan.id)
    } else {
      // Create new
      await supabase
        .from('client_nutrition')
        .insert(planData)
    }

    setSaving(false)
    router.push('/nutrition')
    // The Nutrition tab may be loaded ahead with the old plan: drop it.
    router.refresh()
  }

  if (loading) {
    return <LoadingFrame />
  }

  // Shared look for the fields on this page (Dec 2026 redesign): raised glass,
  // no borders, 16px text so iOS doesn't zoom on focus.
  const input = 'w-full h-[52px] bg-white/10 rounded-2xl px-4 text-base text-white outline-none focus:ring-2 focus:ring-yellow-400'
  const select = 'w-full h-[52px] bg-white/10 rounded-2xl px-4 text-base text-white outline-none focus:ring-2 focus:ring-yellow-400 appearance-none pr-10'
  const label = 'block text-[13.5px] text-zinc-400 mb-2 px-1'

  return (
    <div className="min-h-screen pb-nav">
      <header className="px-4 pt-3 flex items-center gap-3 screen-in">
        <Link
          href="/nutrition"
          aria-label="Back to nutrition"
          className="w-[38px] h-[38px] rounded-full bg-white/10 text-zinc-300 flex items-center justify-center shrink-0 active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-tight text-white leading-tight">Macro calculator</h1>
          <p className="text-zinc-400 text-sm">
            {existingPlan ? 'Edit your plan' : 'Create your nutrition plan'}
          </p>
        </div>
      </header>

      <main className="px-4 pt-6 pb-4 space-y-4 screen-in">
        <section className="bg-white/[0.075] rounded-3xl p-5 space-y-5">
          <h2 className="text-[17px] font-semibold text-white">Your details</h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Height (cm)</label>
              <input
                type="number"
                inputMode="decimal"
                value={calcData.height_cm}
                onChange={(e) => setCalcData({ ...calcData, height_cm: Number(e.target.value) })}
                className={input}
              />
            </div>
            <div>
              <label className={label}>Weight (kg)</label>
              <input
                type="number"
                inputMode="decimal"
                value={calcData.weight_kg}
                onChange={(e) => setCalcData({ ...calcData, weight_kg: Number(e.target.value) })}
                className={input}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Age</label>
              <input
                type="number"
                inputMode="numeric"
                value={calcData.age}
                onChange={(e) => setCalcData({ ...calcData, age: Number(e.target.value) })}
                className={input}
              />
            </div>
            <div>
              <label className={label}>Gender</label>
              <div className="relative">
                <select
                  value={calcData.gender}
                  onChange={(e) => setCalcData({ ...calcData, gender: e.target.value as 'male' | 'female' })}
                  className={select}
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
                <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          <div>
            <label className={label}>Activity level</label>
            <div className="relative">
              <select
                value={calcData.activity_level}
                onChange={(e) => setCalcData({ ...calcData, activity_level: e.target.value as CalcData['activity_level'] })}
                className={select}
              >
                <option value="sedentary">Sedentary (little or no exercise)</option>
                <option value="light">Light (1-3 days a week)</option>
                <option value="moderate">Moderate (3-5 days a week)</option>
                <option value="active">Active (6-7 days a week)</option>
                <option value="very_active">Very active (twice a day)</option>
              </select>
              <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          <div>
            <label className={label}>Goal</label>
            <div className="grid grid-cols-3 gap-2">
              {(['lose', 'maintain', 'gain'] as const).map((goal) => (
                <button
                  key={goal}
                  type="button"
                  onClick={() => setCalcData({ ...calcData, goal })}
                  className={`h-12 rounded-full text-[14.5px] font-semibold transition-colors active:scale-95 ${
                    calcData.goal === goal ? 'bg-yellow-400 text-black' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {goal === 'lose' ? 'Lose fat' : goal === 'maintain' ? 'Maintain' : 'Build muscle'}
                </button>
              ))}
            </div>
          </div>
        </section>

        {macros && (
          <section className="bg-white/[0.075] rounded-3xl p-5">
            <h2 className="text-[17px] font-semibold text-white">Your daily targets</h2>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-[40px] font-extrabold tracking-tight text-white tabular-nums leading-none">
                {Number(macros.calories).toLocaleString()}
              </span>
              <span className="text-zinc-400">calories a day</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 mt-5">
              {([['Protein', macros.protein], ['Carbs', macros.carbs], ['Fat', macros.fats]] as const).map(([name, grams]) => (
                <div key={name} className="rounded-2xl bg-white/10 py-3 text-center">
                  <div className="text-lg font-bold text-white tabular-nums">{grams} g</div>
                  <p className="text-[13px] text-zinc-400">{name}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <button
          type="button"
          onClick={savePlan}
          disabled={saving}
          className="w-full lg:w-fit lg:px-10 h-14 bg-yellow-400 text-black rounded-full font-semibold text-[17px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
        >
          <Save className="w-5 h-5" />
          {saving ? 'Saving...' : existingPlan ? 'Update my plan' : 'Save my plan'}
        </button>
      </main>

      <BottomNav />
    </div>
  )
}
