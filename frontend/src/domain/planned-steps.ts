import type { PaceTarget, PlanStep } from './analysis'
import { targetOf } from './duo'
import { Store } from './storage'
import type { Run } from './types'
import * as Workout from './workout'
import * as Zones from './zones'

export interface Plan {
  steps: PlanStep[]
  label: string
  stepLog?: Run['stepLog']
}

/** Planned steps of the run: the log from the app, else its training, else nothing (a watch-only run). */
export function plannedStepsFor(run: Run): Plan | null {
  if (run.stepLog?.steps.length) return { steps: run.stepLog.steps, label: run.name, stepLog: run.stepLog }
  const trainingId = run.trainingId
  if (!trainingId) return null
  const training = trainingId.startsWith('preset-') ? Workout.findPreset(trainingId.slice(7)) : Store.trainings.get(trainingId)
  return training ? { steps: Workout.flatten(training), label: training.name } : null
}

/** The pace range a step asks for at this fitness; null without a race time or a target. */
export function paceTargetFor(step: PlanStep, vdot: number | null): PaceTarget | null {
  const target = targetOf(step)
  return target && vdot ? Zones.targetPace(vdot, target) : null
}
