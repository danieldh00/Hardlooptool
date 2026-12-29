import type { DuoRole } from './duo'
import type { SportKind } from './sport'
import type { StrengthSet } from './types'
import type { FlatStep } from './workout'

/** A step of a run: a flattened training step, or the lead-in ('ready'). */
export type RunStep = Omit<FlatStep, 'kind'> & { kind: FlatStep['kind'] | 'ready'; /** Turn around at the start of this step (duo training). */ turn?: true }

/** Moment the clock started, stopped or jumped: [wall clock ms, elapsed ms, 1 = running / 0 = stopped]. */
export type Mark = [number, number, number]

/** The run in progress. Stored in localStorage (`hl:activeRun`), so a reload just continues the run. */
export interface RunState {
  steps: RunStep[]
  trainingId: string
  name: string
  accumulatedMs: number
  /** Epoch ms of the last start, or null while paused. */
  runningSince: number | null
  startedAt: number
  finished: boolean
  marks: Mark[]
  /** Missing means run. */
  sport?: SportKind
  /** Strength: what was lifted, by index of the exercise step. */
  sets?: Record<number, StrengthSet>
  /** Duo training: which of the two runners this phone belongs to. */
  duo?: DuoRole
}

export interface Position {
  index: number
  step: RunStep | null
  stepStartMs: number
  stepElapsedMs: number
  stepRemainingMs: number
  elapsedMs: number
}

export type CueType = 'go' | 'turn' | 'tick' | 'half' | 'done'
export interface Cue {
  at: number
  type: CueType
}

// Run engine: keeps track of where you are in the training, purely from the wall clock (Date.now).
// Timers may stutter or stand still completely (screen off): as soon as the page gets a tick again,
// the position is right again. The marks are only for the analysis afterwards, the position never
// comes from them.
const MAX_MARKS = 400

const mark = (state: RunState, now: number, elapsed: number, running: boolean): Mark[] =>
  state.marks.length >= MAX_MARKS ? state.marks : [...state.marks, [now, Math.round(elapsed), running ? 1 : 0]]

/** Starts a run now. `steps` is the flat list from `Workout.flatten()` (optionally with a 'ready' step first). */
export function create({ steps, trainingId, name, sport, duo }: { steps: RunStep[]; trainingId: string; name: string; sport?: SportKind; duo?: DuoRole }): RunState {
  const now = Date.now()
  return { steps, trainingId, name, accumulatedMs: 0, runningSince: now, startedAt: now, finished: false, marks: [[now, 0, 1]], ...(sport ? { sport } : {}), ...(duo ? { duo } : {}) }
}

export function totalMs(state: Pick<RunState, 'steps'>): number {
  return state.steps.reduce((sum, step) => sum + step.duration * 1000, 0)
}

export function elapsedMs(state: RunState, now: number = Date.now()): number {
  const running = state.runningSince !== null ? now - state.runningSince : 0
  return Math.min(totalMs(state), state.accumulatedMs + Math.max(0, running))
}

/** Where are we? `index === steps.length` means: done. */
export function position(state: RunState, now: number = Date.now()): Position {
  const elapsed = elapsedMs(state, now)
  let start = 0
  for (const [index, step] of state.steps.entries()) {
    const duration = step.duration * 1000
    if (elapsed < start + duration) {
      return { index, step, stepStartMs: start, stepElapsedMs: elapsed - start, stepRemainingMs: start + duration - elapsed, elapsedMs: elapsed }
    }
    start += duration
  }
  return { index: state.steps.length, step: null, stepStartMs: start, stepElapsedMs: 0, stepRemainingMs: 0, elapsedMs: elapsed }
}

/**
 * How long the clock really ran, without the lead-in. Not the same as the position: 'next' jumps ahead in the training
 * and 'previous' jumps back, and neither is time spent.
 */
export function ranMs(state: RunState, now: number = Date.now()): number {
  const lead = state.steps[0]?.kind === 'ready' ? state.steps[0].duration * 1000 : 0
  // Beyond the limit the jumps are no longer known, so then the position is the best there is.
  if (state.marks.length === 0 || state.marks.length >= MAX_MARKS) return Math.max(0, elapsedMs(state, now) - lead)
  const total = totalMs(state)
  return state.marks.reduce((sum, [wall, elapsed, running], index) => {
    if (!running) return sum
    const until = state.marks[index + 1]?.[0] ?? now
    return sum + Math.max(0, Math.min(total, elapsed + until - wall) - Math.max(lead, elapsed))
  }, 0)
}

export function isRunning(state: RunState): boolean {
  return state.runningSince !== null && !state.finished
}

export function pause(state: RunState, now: number = Date.now()): RunState {
  if (state.runningSince === null) return state
  const elapsed = elapsedMs(state, now)
  return { ...state, accumulatedMs: elapsed, runningSince: null, marks: mark(state, now, elapsed, false) }
}

export function resume(state: RunState, now: number = Date.now()): RunState {
  if (state.runningSince !== null || state.finished) return state
  return { ...state, runningSince: now, marks: mark(state, now, state.accumulatedMs, true) }
}

function seekTo(state: RunState, ms: number, now: number = Date.now()): RunState {
  const clamped = Math.max(0, Math.min(totalMs(state), ms))
  const running = state.runningSince !== null
  return { ...state, accumulatedMs: clamped, runningSince: running ? now : null, marks: mark(state, now, clamped, running) }
}

export function skip(state: RunState, now: number = Date.now()): RunState {
  const pos = position(state, now)
  if (!pos.step) return state
  return seekTo(state, pos.stepStartMs + pos.step.duration * 1000, now)
}

/** Within the first 3 seconds of a step: to the previous step, else back to the start of this one (like a music player). */
export function previous(state: RunState, now: number = Date.now()): RunState {
  const pos = position(state, now)
  const before = state.steps[pos.index - 1]
  if (pos.index > 0 && before && pos.stepElapsedMs < 3000) return seekTo(state, pos.stepStartMs - before.duration * 1000, now)
  return seekTo(state, pos.stepStartMs, now)
}

/** Signals for everything still to come, as absolute times. Only meaningful while the run is going. */
export function cues(state: RunState, now: number = Date.now()): Cue[] {
  if (!isRunning(state)) return []
  const base = now - elapsedMs(state, now) // epoch ms of "time 0"
  const out: Cue[] = []
  let start = 0
  for (const [index, step] of state.steps.entries()) {
    const duration = step.duration * 1000
    const end = start + duration
    if (index > 0) out.push({ at: base + start, type: step.turn ? 'turn' : 'go' })
    // Count down the last three seconds, only when the step is long enough not to make a beep concert of it.
    if (step.duration >= 10) for (const second of [3, 2, 1]) out.push({ at: base + end - second * 1000, type: 'tick' })
    if (step.duration >= 60 && step.kind !== 'ready') out.push({ at: base + start + duration / 2, type: 'half' })
    start = end
  }
  out.push({ at: base + start, type: 'done' })
  return out.filter((cue) => cue.at >= now - 50)
}
