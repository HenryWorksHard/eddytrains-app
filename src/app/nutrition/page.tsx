import { getVerifiedUser } from '@/app/lib/auth-claims'
import { createClient } from '../lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import BottomNav from '../components/BottomNav'
import PageHeader from '../components/PageHeader'
import Link from 'next/link'
import { Calculator, Users } from 'lucide-react'
import Sidebar from '@/components/Sidebar'
import TrainerNutritionView from './TrainerNutritionView'
import MealTracker from './MealTracker'

export const revalidate = 0 // Disable caching for debugging

// Admin client for bypassing RLS if needed
function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  
  if (!url || !key) {
    console.error('[Nutrition] Missing Supabase env vars:', { url: !!url, key: !!key })
    throw new Error('Missing Supabase configuration')
  }
  
  return createAdminClient(url, key, { 
    auth: { autoRefreshToken: false, persistSession: false } 
  })
}

export default async function NutritionPage() {
  const supabase = await createClient()
  
  const user = await getVerifiedUser(supabase)
  
  if (!user) {
    redirect('/login')
  }

  // Get user profile with role - try admin client first, fallback to regular
  let profile = null
  let profileError = null
  
  try {
    const adminClient = getAdminClient()
    const result = await adminClient
      .from('profiles')
      .select('role, can_access_nutrition, organization_id')
      .eq('id', user.id)
      .single()
    profile = result.data
    profileError = result.error
  } catch (e) {
    console.error('[Nutrition] Admin client failed, using regular client:', e)
    // Fallback to regular client
    const result = await supabase
      .from('profiles')
      .select('role, can_access_nutrition, organization_id')
      .eq('id', user.id)
      .single()
    profile = result.data
    profileError = result.error
  }

  console.log('[Nutrition] Profile query:', { 
    userId: user.id, 
    userEmail: user.email,
    profile: profile,
    error: profileError?.message 
  })

  const role = profile?.role || 'client'
  const isTrainer = ['trainer', 'admin', 'company_admin', 'super_admin'].includes(role)
  
  console.log('[Nutrition] Role detection:', { role, isTrainer })

  // TRAINER VIEW - Show client selector
  if (isTrainer) {
    // Get all clients in the organization
    let clients = null
    try {
      const adminClient = getAdminClient()
      const { data } = await adminClient
        .from('profiles')
        .select('id, full_name, email')
        .eq('organization_id', profile?.organization_id)
        .eq('role', 'client')
        .order('full_name')
      clients = data
    } catch (e) {
      console.error('[Nutrition] Failed to get clients:', e)
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('organization_id', profile?.organization_id)
        .eq('role', 'client')
        .order('full_name')
      clients = data
    }

    return (
      <>
        {/* Sidebar handles both desktop (full sidebar) and mobile (hamburger menu) */}
        <Sidebar />
        
        <main className="lg:ml-64 p-4 lg:p-8 pt-20 lg:pt-8 pb-8">
          {/* Mobile title - shown below mobile header */}
          <div className="lg:hidden mb-4">
            <h1 className="text-xl font-bold text-white">Nutrition</h1>
            <p className="text-zinc-400 text-sm">View and manage client nutrition plans</p>
          </div>
          
          {/* Desktop header */}
          <div className="hidden lg:block mb-6">
            <h1 className="text-2xl lg:text-3xl font-bold text-white">Nutrition</h1>
            <p className="text-zinc-400 mt-1">View and manage client nutrition plans</p>
          </div>
          
          <TrainerNutritionView clients={clients || []} />
        </main>
      </>
    )
  }

  // CLIENT VIEW - Show their own nutrition
  const [trainerPlanResult, clientPlanResult] = await Promise.all([
    supabase
      .from('client_nutrition')
      .select(`*, nutrition_plans (*)`)
      .eq('client_id', user.id)
      .eq('is_active', true)
      .eq('created_by_type', 'trainer')
      .single(),
    
    supabase
      .from('client_nutrition')
      .select('*')
      .eq('client_id', user.id)
      .eq('is_active', true)
      .eq('created_by_type', 'client')
      .single()
  ])

  const trainerPlan = trainerPlanResult.data
  const clientPlan = clientPlanResult.data

  if (!profile?.can_access_nutrition) {
    return (
      <div className="min-h-screen pb-nav">
        <PageHeader title="Nutrition" />
        <main className="px-6 py-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center">
            <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-zinc-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h2 className="text-xl font-semibold text-white mb-2">Nutrition Not Enabled</h2>
            <p className="text-zinc-400">Contact your coach to enable nutrition tracking for your account.</p>
          </div>
        </main>
        <BottomNav />
      </div>
    )
  }

  const trainerNutrition = trainerPlan ? {
    calories: trainerPlan.custom_calories || trainerPlan.nutrition_plans?.calories || 0,
    protein: trainerPlan.custom_protein || trainerPlan.nutrition_plans?.protein || 0,
    carbs: trainerPlan.custom_carbs || trainerPlan.nutrition_plans?.carbs || 0,
    fats: trainerPlan.custom_fats || trainerPlan.nutrition_plans?.fats || 0,
    planName: trainerPlan.nutrition_plans?.name || 'Coach Plan',
    notes: trainerPlan.notes
  } : null

  const clientNutrition = clientPlan ? {
    calories: clientPlan.custom_calories || 0,
    protein: clientPlan.custom_protein || 0,
    carbs: clientPlan.custom_carbs || 0,
    fats: clientPlan.custom_fats || 0,
  } : null

  const hasAnyPlan = trainerNutrition || clientNutrition

  // The meal log counts down from the coach's plan when there is one, since
  // that's the plan the coach is holding them to, otherwise from their own.
  const mealTarget = trainerNutrition ?? clientNutrition

  const planCard = (
    title: string,
    plan: { calories: number; protein: number; carbs: number; fats: number },
    extra?: { name?: string | null; notes?: string | null; edit?: boolean },
  ) => (
    <section>
      <div className="flex items-baseline justify-between px-1 mb-3">
        <h2 className="text-[17px] font-semibold text-white">{title}</h2>
        {extra?.edit ? (
          <Link href="/nutrition/calculator" className="text-sm text-yellow-400">Edit</Link>
        ) : extra?.name ? (
          <span className="text-sm text-zinc-500 truncate ml-3">{extra.name}</span>
        ) : null}
      </div>
      <div className="rounded-3xl bg-white/[0.075] p-5">
        <div className="flex items-baseline justify-between">
          <span className="text-zinc-400">Calories</span>
          <span className="text-2xl font-bold text-white tabular-nums">{Number(plan.calories).toLocaleString()}</span>
        </div>
        <div className="grid grid-cols-3 gap-2.5 mt-4">
          {([['Protein', plan.protein], ['Carbs', plan.carbs], ['Fat', plan.fats]] as const).map(([label, value]) => (
            <div key={label} className="rounded-2xl bg-white/[0.08] py-3 text-center">
              <div className="text-lg font-bold text-white tabular-nums">{value} g</div>
              <p className="text-[13px] text-zinc-400">{label}</p>
            </div>
          ))}
        </div>
        {extra?.notes && (
          <div className="mt-4 pt-4 border-t border-white/10">
            <p className="text-[13px] text-zinc-500 mb-1.5">Notes from your coach</p>
            <p className="text-zinc-300 text-sm whitespace-pre-wrap">{extra.notes}</p>
          </div>
        )}
      </div>
    </section>
  )

  return (
    <div className="min-h-screen pb-nav">
      <header className="px-5 pt-4 flex items-center justify-between">
        <h1 className="text-[26px] font-bold tracking-tight text-white">Nutrition</h1>
        <Link
          href="/nutrition/calculator"
          aria-label="Macro calculator"
          className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-zinc-300 active:scale-95 transition-transform"
        >
          <Calculator className="w-[18px] h-[18px]" />
        </Link>
      </header>

      <main className="px-4 pt-5 pb-4 space-y-8">
        {hasAnyPlan && <MealTracker target={mealTarget} />}

        {!hasAnyPlan && (
          <div className="rounded-3xl bg-white/[0.075] p-7 text-center">
            <div className="w-14 h-14 bg-white/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <Calculator className="w-7 h-7 text-yellow-400" />
            </div>
            <h2 className="text-xl font-semibold text-white mb-2">No nutrition plan yet</h2>
            <p className="text-zinc-400 mb-6">Work out your own macros, or wait for your coach to set a plan.</p>
            <Link href="/nutrition/calculator" className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-full bg-yellow-400 text-black font-semibold">
              <Calculator className="w-5 h-5" />
              Create my plan
            </Link>
          </div>
        )}

        {!hasAnyPlan && <MealTracker target={null} />}

        {trainerNutrition && planCard("Coach's plan", trainerNutrition, { name: trainerNutrition.planName, notes: trainerNutrition.notes })}

        {clientNutrition && planCard('My plan', clientNutrition, { edit: true })}

        {trainerNutrition && !clientNutrition && (
          <Link href="/nutrition/calculator" className="flex items-center justify-between rounded-3xl bg-white/[0.075] p-5">
            <span>
              <span className="block text-white font-medium">Create my own plan</span>
              <span className="block text-zinc-500 text-sm mt-0.5">Work out macros for your goals</span>
            </span>
            <Calculator className="w-5 h-5 text-yellow-400 shrink-0" />
          </Link>
        )}
      </main>

      <BottomNav />
    </div>
  )
}
