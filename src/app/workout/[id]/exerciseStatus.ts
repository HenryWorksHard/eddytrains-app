// Shared rules for what kind of exercise a slot is and when it counts as
// done. ExerciseCard uses them to draw its own state and WorkoutClient uses
// the same ones to work out which exercise is current, so the two can never
// disagree about where the client is in the session.

export interface SetShape {
  set_number: number
  reps: string
  weight_type?: string
  cardio_type?: string
}

export interface LogShape {
  set_number: number
  weight_kg: number | null
  reps_completed: number | null
  steps_completed?: number | null
  is_skipped?: boolean
}

// Only an exercise literally named "Steps" uses steps-only mode (not
// walking or running).
export function isStepsExerciseName(name: string): boolean {
  return name.toLowerCase() === 'steps'
}

// Cardio exercises (duration/distance, no weight tracking): any set has a
// cardio_type, OR the name is a cardio activity and it is set as bodyweight.
export function isCardioExercise(sets: SetShape[], name: string): boolean {
  const hasCardioType = sets.some(s => s.cardio_type && s.cardio_type !== '')
  if (hasCardioType) return true

  // Whole words only: a substring match made "Crunch" and "Trunk rotation"
  // cardio (they contain "run") and "Walking lunges" cardio, so the client
  // got one Mark complete box instead of their sets. A strength movement
  // word in the name rules it out even next to a cardio word.
  // No bare "walk": Farmers Walk, Crab Walk and Walk-Outs are strength work.
  const cardioWords = /\b(running|run|cycling|bike|bikeerg|skierg|rowerg|rowing|row machine|treadmill|elliptical|walking|swim|swimming|cardio)\b/
  const strengthWords = /\b(lunges?|carry|carries|squats?|deadlifts?|press|curls?|raises?|planks?|crunch(es)?)\b/
  const nameLower = name.toLowerCase()
  const isCardioName = cardioWords.test(nameLower) && !strengthWords.test(nameLower)
  const isBodyweight = sets.some(s => s.weight_type === 'bodyweight')

  return isCardioName && isBodyweight
}

// A set is logged when it has its main value (reps, or steps for a steps
// exercise) and is not marked skipped.
export function isSetLogged(log: LogShape | undefined, stepsMode: boolean): boolean {
  if (!log || log.is_skipped === true) return false
  return stepsMode
    ? log.steps_completed !== null && log.steps_completed !== undefined
    : log.reps_completed !== null && log.reps_completed !== undefined
}

// An exercise is complete when it was skipped as a whole, when a cardio
// exercise was marked complete, or when every set is logged or skipped. One
// with no sets has nothing to log, so it counts as complete; otherwise focus
// and "Exercise N of M" would stop on it for good.
export function isExerciseComplete(
  sets: SetShape[],
  name: string,
  getLog: (setNumber: number) => LogShape | undefined,
  exerciseSkipped: boolean,
): boolean {
  if (exerciseSkipped) return true
  if (isCardioExercise(sets, name)) return !!getLog(1)?.reps_completed
  if (sets.length === 0) return true
  const stepsMode = isStepsExerciseName(name)
  return sets.every(s => {
    const log = getLog(s.set_number)
    return log?.is_skipped === true || isSetLogged(log, stepsMode)
  })
}
