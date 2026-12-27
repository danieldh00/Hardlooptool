import { distanceAt, wallRangeForStep, type Streams } from './analysis'
import { stepsForRole } from './duo'
import type { Run, StepLog } from './types'
import type { FlatStep } from './workout'

/** Two people who trained at the same time: which training belongs to which workout, and their heart rates on one clock. */

interface Timed {
  startedAt: number
  seconds: number
}

/** The training that ran for at least half of the shorter of the two at the same time as the workout; the one that overlaps most. */
export function trainedTogether(workout: Timed, runs: Run[]): Run | null {
  let best: Run | null = null
  let most = 0
  for (const run of runs) {
    const start = Math.max(run.startedAt, workout.startedAt)
    const end = Math.min(run.startedAt + run.elapsed * 1000, workout.startedAt + workout.seconds * 1000)
    const shared = (end - start) / 1000
    if (shared > most && shared >= Math.min(run.elapsed, workout.seconds) / 2) {
      best = run
      most = shared
    }
  }
  return best
}

export interface HeartPoint {
  /** Seconds from the moment the first of the two started. */
  t: number
  hr: number
}

/** Heart rates of one person on the shared clock, thinned out to about `max` points. */
export function heartOnClock(streams: Streams, startedAt: number, zero: number, max = 360): HeartPoint[] {
  const shift = Math.round((startedAt - zero) / 1000)
  const step = Math.max(1, Math.ceil(streams.t.length / max))
  const out: HeartPoint[] = []
  for (let i = 0; i < streams.t.length; i += step) {
    const hr = streams.hr?.[i]
    if (hr) out.push({ t: (streams.t[i] ?? 0) + shift, hr })
  }
  return out
}

/** The heart rate nearest to a moment, or null when there is none within half a minute. */
export function heartAt(points: HeartPoint[], t: number): number | null {
  let found: HeartPoint | null = null
  for (const point of points) {
    if (Math.abs(point.t - t) <= 30 && (!found || Math.abs(point.t - t) < Math.abs(found.t - t))) found = point
  }
  return found?.hr ?? null
}

/** The Watch reports its distance in small lumps, so the speed is taken over some time around the moment. */
const SPEED_SPAN = 12

/** Metres per second around a moment on the shared clock, or null when this person was not training then. */
export function speedAt(streams: Streams, startedAt: number, zero: number, t: number): number | null {
  const at = t - (startedAt - zero) / 1000
  const first = streams.t[0] ?? 0
  const last = streams.t[streams.t.length - 1] ?? 0
  if (at < first || at > last) return null
  const [from, to] = [Math.max(first, at - SPEED_SPAN), Math.min(last, at + SPEED_SPAN)]
  return to > from ? Math.max(0, distanceAt(streams, to) - distanceAt(streams, from)) / (to - from) : null
}

export interface DuoStep {
  /** Seconds on the shared clock. */
  start: number
  end: number
  kind: string
  /** What the fastest and the other runner did. */
  labels: [string, string]
}

/** The steps of a duo training on the shared clock. The log is the one of the fastest runner. */
export function duoSteps(log: StepLog, zero: number): DuoStep[] {
  const steady = stepsForRole(log.steps as FlatStep[], 'steady')
  return log.steps.flatMap((step, index) => {
    const range = wallRangeForStep(log, index)
    return range ? [{ start: (range[0] - zero) / 1000, end: (range[1] - zero) / 1000, kind: step.kind, labels: [step.label ?? '', steady[index]?.label ?? ''] as [string, string] }] : []
  })
}

export const stepAt = (steps: DuoStep[], t: number): DuoStep | null => steps.find((step) => t >= step.start && t < step.end) ?? null

export interface Repeat {
  start: number
  /** Per person the highest heart rate of the fast part, and how far it dropped in the recovery after it. */
  people: { peak: number | null; drop: number | null }[]
}
/** The heart rate still rises a little after the fast part. */
const LAG = 15
/** A shorter burst is over before the heart rate shows it. */
const MIN_FAST = 45

/** Every fast part of a duo training (out and back is one) with the heart rate of both. */
export function repeatsOf(steps: DuoStep[], people: HeartPoint[][]): Repeat[] {
  const out: Repeat[] = []
  for (let i = 0; i < steps.length; i++) {
    const first = steps[i]
    if (first?.kind !== 'fast') continue
    let last = first
    while (steps[i + 1]?.kind === 'fast') last = steps[++i] ?? last
    if (last.end - first.start < MIN_FAST) continue
    const rest = steps[i + 1]
    out.push({
      start: first.start,
      people: people.map((points) => {
        const beats = (from: number, to: number): number[] => points.filter((point) => point.t >= from && point.t <= to).map((point) => point.hr)
        const fast = beats(first.start, last.end + LAG)
        const calm = rest ? beats(rest.start, rest.end) : []
        const peak = fast.length ? Math.max(...fast) : null
        return { peak, drop: peak !== null && calm.length ? Math.max(0, peak - Math.min(...calm)) : null }
      }),
    })
  }
  return out
}
