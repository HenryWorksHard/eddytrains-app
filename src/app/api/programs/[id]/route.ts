import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthContext, unauthorized, forbidden, isTrainerRole, getEffectiveOrgIdStrict } from '@/app/lib/auth-guard'

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const ctx = await getAuthContext()
    if (!ctx) return unauthorized()
    if (!isTrainerRole(ctx.role)) return forbidden()

    // Fetch program metadata first so we can assert org ownership.
    const { data: program, error: programError } = await getAdminClient()
      .from('programs')
      .select('*')
      .eq('id', id)
      .single()

    if (programError) {
      console.error('Error fetching program:', programError)
      throw programError
    }

    const effectiveOrg = await getEffectiveOrgIdStrict(ctx)
    if (ctx.role !== 'super_admin' && program?.organization_id !== effectiveOrg) {
      return forbidden()
    }

    // Fetch parent workouts (where parent_workout_id is null)
    const { data: workouts, error: workoutsError } = await getAdminClient()
      .from('program_workouts')
      .select(`
        *,
        workout_exercises (
          *,
          exercise_sets (*),
          exercises:exercise_uuid (category, muscle_group)
        )
      `)
      .eq('program_id', id)
      .is('parent_workout_id', null)
      .order('order_index')

    if (workoutsError) {
      console.error('Error fetching workouts:', workoutsError)
      throw workoutsError
    }

    // Fetch finishers (child workouts) and attach to parents
    const { data: finishers, error: finishersError } = await getAdminClient()
      .from('program_workouts')
      .select(`
        *,
        workout_exercises (
          *,
          exercise_sets (*),
          exercises:exercise_uuid (category, muscle_group)
        )
      `)
      .eq('program_id', id)
      .not('parent_workout_id', 'is', null)

    if (finishersError) {
      console.error('Error fetching finishers:', finishersError)
      // Don't throw - finishers are optional
    }

    // Helper to transform workout exercises with category from joined exercises table
    const transformExercises = (exercises: any[]) => {
      return exercises?.map(ex => ({
        ...ex,
        // Use category from exercises table if available, fallback to muscle_group
        category: ex.exercises?.category || ex.exercises?.muscle_group || ex.category || 'strength',
        exercises: undefined // Remove the nested exercises object
      })) || []
    }

    // Transform workouts to include exercise categories
    const transformedWorkouts = (workouts || []).map(workout => ({
      ...workout,
      workout_exercises: transformExercises(workout.workout_exercises)
    }))

    // Transform finishers similarly
    const transformedFinishers = (finishers || []).map(finisher => ({
      ...finisher,
      workout_exercises: transformExercises(finisher.workout_exercises)
    }))

    // Attach finishers to their parent workouts
    const workoutsWithFinishers = transformedWorkouts.map(workout => {
      const finisher = transformedFinishers?.find(f => f.parent_workout_id === workout.id)
      return {
        ...workout,
        finisher: finisher || null
      }
    })

    return NextResponse.json({ 
      program,
      workouts: workoutsWithFinishers
    })

  } catch (error) {
    console.error('Error getting program:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to get program' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const ctx = await getAuthContext()
    if (!ctx) return unauthorized()
    if (!isTrainerRole(ctx.role)) return forbidden()

    // Load target program to check org ownership before deleting.
    const { data: program } = await getAdminClient()
      .from('programs')
      .select('organization_id')
      .eq('id', id)
      .single()
    if (!program) return NextResponse.json({ error: 'Program not found' }, { status: 404 })

    const effectiveOrg = await getEffectiveOrgIdStrict(ctx)
    if (ctx.role !== 'super_admin' && program.organization_id !== effectiveOrg) {
      return forbidden()
    }

    // DATA-LOSS GUARD (2026-08-26 re-audit): deleting a program used to
    // rely on "should cascade" — and the FK chain
    //   programs → program_workouts → workout_logs → set_logs
    // meant one click permanently destroyed every assigned client's
    // logged history. The workout_logs.workout_id FK is now SET NULL
    // (migration 20260826_stop_remaining_cascade...) so history survives,
    // but a trainer almost never actually wants to nuke a program that
    // clients have trained against. Block the delete when any client has
    // logged history under this program's workouts; the trainer can
    // deactivate instead. super_admin can still force via ?force=true.
    const url = new URL(request.url)
    const force = url.searchParams.get('force') === 'true' && ctx.role === 'super_admin'
    if (!force) {
      // Fail closed: if either check can't run, don't delete.
      const cantCheck = () =>
        NextResponse.json(
          { error: 'check_failed', message: 'Could not check whether clients use this program. Try again.' },
          { status: 503 },
        )

      // Someone still on it (an assignment or a bought licence) blocks the
      // delete too, even before they have logged anything.
      const { count: activeAssignments, error: assignErr } = await getAdminClient()
        .from('client_programs')
        .select('id', { count: 'exact', head: true })
        .eq('program_id', id)
        .eq('is_active', true)
      if (assignErr) return cantCheck()
      if ((activeAssignments ?? 0) > 0) {
        return NextResponse.json(
          {
            error: 'program_in_use',
            message: 'Clients are currently on this program. Unassign it from them, or deactivate it instead of deleting.',
            activeAssignments,
          },
          { status: 409 },
        )
      }

      const { data: pw, error: pwErr } = await getAdminClient()
        .from('program_workouts')
        .select('id')
        .eq('program_id', id)
      if (pwErr) return cantCheck()
      const workoutIds = (pw || []).map((w) => w.id)
      if (workoutIds.length > 0) {
        const { count, error: countErr } = await getAdminClient()
          .from('workout_logs')
          .select('id', { count: 'exact', head: true })
          .in('workout_id', workoutIds)
        if (countErr) return cantCheck()
        if ((count ?? 0) > 0) {
          return NextResponse.json(
            {
              error: 'program_has_history',
              message:
                'Clients have logged workouts under this program. Deactivate it instead of deleting to preserve their history.',
              loggedWorkouts: count,
            },
            { status: 409 },
          )
        }
      }
    }

    // Delete program (cascades template rows; client history is now
    // detached via SET NULL, not destroyed).
    const { error } = await getAdminClient()
      .from('programs')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Error deleting program:', error)
      throw error
    }

    return NextResponse.json({ success: true })

  } catch (error) {
    console.error('Error deleting program:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete program' },
      { status: 500 }
    )
  }
}
