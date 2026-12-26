import type { Streams } from './analysis'
import type { Run } from './types'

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

/**
 * The trainings to look in for a workout. What comes from Strava may only be shown to the athlete it belongs to, so it is left out
 * when the viewer is the person with the Watch.
 */
export function comparable(runs: Run[], own: boolean): Run[] {
  return own ? runs.filter((run) => !run.activity?.id.startsWith('strava-')) : runs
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
