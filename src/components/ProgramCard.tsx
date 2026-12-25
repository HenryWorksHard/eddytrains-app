'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import { Copy, Dumbbell, Edit2, MoreHorizontal, Trash2 } from 'lucide-react'
import { BUTTON, Field, INPUT, IconBubble, List, Row, Sheet, Tag } from '@/components/admin/ui'

interface Program {
  id: string
  name: string
  description: string | null
  category: string
  duration_weeks: number | null
  difficulty: string
  is_active: boolean
}

/** One program in a list: tap to edit, with copy and delete behind the dots. */
export default function ProgramCard({ program, onIt = 0, note }: { program: Program; onIt?: number; note?: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const router = useRouter()
  const supabase = createClient()
  const [showDuplicateModal, setShowDuplicateModal] = useState(false)
  const [newName, setNewName] = useState(`${program.name} (Copy)`)
  const [duplicating, setDuplicating] = useState(false)
  const [error, setError] = useState('')

  const handleDuplicate = async () => {
    if (!newName.trim()) {
      setError('Please enter a program name')
      return
    }

    if (newName.trim() === program.name) {
      setError('Please choose a different name')
      return
    }

    setDuplicating(true)
    setError('')

    try {
      // 1. Get the full program with workouts, exercises, and sets
      const { data: fullProgram, error: fetchError } = await supabase
        .from('programs')
        .select(`
          *,
          program_workouts (
            *,
            workout_exercises (
              *,
              exercise_sets (*)
            )
          )
        `)
        .eq('id', program.id)
        .single()

      if (fetchError) throw fetchError

      // 2. Create new program (preserve organization_id from original)
      const { data: newProgram, error: programError } = await supabase
        .from('programs')
        .insert({
          name: newName.trim(),
          description: fullProgram.description,
          category: fullProgram.category,
          difficulty: fullProgram.difficulty,
          duration_weeks: fullProgram.duration_weeks,
          is_active: true,
          organization_id: fullProgram.organization_id,
          // Carry the library across so a duplicated catalog program lands in
          // the Rehab Catalog tab (flagged as needing a slug), which is how a
          // new version of a sellable program gets made. The slug itself is
          // deliberately NOT copied — one slug, one live program.
          program_kind: fullProgram.program_kind ?? 'custom',
        })
        .select()
        .single()

      if (programError) throw programError

      // 3. Copy workouts
      for (const workout of fullProgram.program_workouts || []) {
        const { data: newWorkout, error: workoutError } = await supabase
          .from('program_workouts')
          .insert({
            program_id: newProgram.id,
            name: workout.name,
            day_of_week: workout.day_of_week,
            order_index: workout.order_index,
            notes: workout.notes,
          })
          .select()
          .single()

        if (workoutError) throw workoutError

        // 4. Copy exercises
        for (const exercise of workout.workout_exercises || []) {
          const { data: newExercise, error: exerciseError } = await supabase
            .from('workout_exercises')
            .insert({
              workout_id: newWorkout.id,
              exercise_id: exercise.exercise_id,
              exercise_name: exercise.exercise_name,
              order_index: exercise.order_index,
              notes: exercise.notes,
              superset_group: exercise.superset_group,
            })
            .select()
            .single()

          if (exerciseError) throw exerciseError

          // 5. Copy sets
          if (exercise.exercise_sets?.length > 0) {
            const setsToInsert = exercise.exercise_sets.map((set: any) => ({
              exercise_id: newExercise.id,
              set_number: set.set_number,
              reps: set.reps,
              intensity_type: set.intensity_type,
              intensity_value: set.intensity_value,
              rest_seconds: set.rest_seconds,
              rest_bracket: set.rest_bracket,
              weight_type: set.weight_type,
              notes: set.notes,
            }))

            const { error: setsError } = await supabase
              .from('exercise_sets')
              .insert(setsToInsert)

            if (setsError) throw setsError
          }
        }
      }

      // Success - close modal and refresh
      setShowDuplicateModal(false)
      router.refresh()
    } catch (err) {
      console.error('Error duplicating program:', err)
      setError(err instanceof Error ? err.message : 'Failed to duplicate program')
    } finally {
      setDuplicating(false)
    }
  }

  const handleDelete = async () => {
    if (!confirm(`Are you sure you want to delete "${program.name}"? This cannot be undone.`)) {
      return
    }

    // Through the API, never straight from the browser: the route refuses
    // to delete a program clients are on or have logged history under.
    try {
      const res = await fetch(`/api/programs/${program.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        alert(body.message || body.error || 'Could not delete this program.')
        return
      }
      router.refresh()
    } catch {
      alert('Could not delete this program. Check your connection and try again.')
    }
  }

  const facts = [
    program.duration_weeks ? `${program.duration_weeks} ${program.duration_weeks === 1 ? 'week' : 'weeks'}` : null,
    program.difficulty ? program.difficulty.charAt(0).toUpperCase() + program.difficulty.slice(1) : null,
    onIt ? `${onIt} ${onIt === 1 ? 'client' : 'clients'} on it` : null,
  ].filter(Boolean)

  return (
    <div className="flex items-center">
      <div className="flex-1 min-w-0">
        <Row
          href={`/programs/${program.id}/edit`}
          leading={<IconBubble><Dumbbell className="w-[22px] h-[22px]" /></IconBubble>}
          title={program.name}
          subtitle={facts.join(', ') || program.description || undefined}
          right={note || !program.is_active ? <span className="flex gap-2">{note}{!program.is_active && <Tag tone="red">Off</Tag>}</span> : undefined}
        />
      </div>
      <button type="button" onClick={() => setMenuOpen(true)} aria-label={`More for ${program.name}`} className="shrink-0 w-11 h-11 mr-2 rounded-full flex items-center justify-center text-zinc-400 active:bg-white/10">
        <MoreHorizontal className="w-5 h-5" />
      </button>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={program.name}>
        {program.description && <p className="text-[15px] text-zinc-400 px-1 -mt-2 mb-4">{program.description}</p>}
        <List>
          <Row href={`/programs/${program.id}/edit`} leading={<Edit2 className="w-5 h-5 text-yellow-400" />} title="Edit" />
          <Row onClick={() => { setMenuOpen(false); setShowDuplicateModal(true) }} leading={<Copy className="w-5 h-5 text-yellow-400" />} title="Duplicate" />
          <Row onClick={() => { setMenuOpen(false); void handleDelete() }} leading={<Trash2 className="w-5 h-5 text-red-300" />} title={<span className="text-red-300">Delete</span>} />
        </List>
      </Sheet>

      <Sheet open={showDuplicateModal} onClose={() => setShowDuplicateModal(false)} title="Duplicate program">
        <Field label="Name of the copy" hint={`Every workout and exercise in ${program.name} comes with it.`}>
          <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} className={INPUT} autoFocus />
        </Field>
        {error && <p role="alert" className="text-[15px] text-red-300 mt-3 px-1">{error}</p>}
        <button type="button" onClick={handleDuplicate} disabled={duplicating} className={`${BUTTON} mt-5`}>{duplicating ? 'Copying' : 'Duplicate'}</button>
      </Sheet>
    </div>
  )
}
