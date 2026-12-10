import type { RunState } from './runner'
import type { StepLog } from './types'

/**
 * Compact log of a run for the history: the steps (without the lead-in) and the moments the clock ran or
 * stopped. marks = [[wall clock ms, elapsed ms, 1 = running / 0 = stopped], ...].
 */
export function stepLogFromRun(state: Pick<RunState, 'steps' | 'marks'> | null): StepLog | null {
  if (!state || !Array.isArray(state.steps)) return null
  const lead = state.steps[0]?.kind === 'ready' ? state.steps[0].duration : 0
  const steps = state.steps
    .filter((step) => step.kind !== 'ready')
    .slice(0, 300)
    .map((step) => {
      const out: StepLog['steps'][number] = { kind: step.kind, duration: step.duration }
      if (step.label) out.label = step.label.slice(0, 60)
      if (step.distance) out.distance = step.distance
      if (step.target) out.target = step.target
      if (step.rep) {
        out.rep = step.rep
        out.reps = step.reps
      }
      return out
    })
  const marks = state.marks.slice(0, 400).map(([wall, elapsed, running]): [number, number, number] => [Math.round(wall), Math.round(elapsed - lead * 1000), running ? 1 : 0])
  return { steps, marks }
}
