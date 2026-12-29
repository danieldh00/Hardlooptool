import { sportOf, type SportKind } from './sport'
import { combinedWorkouts, dayOf } from './stats'
import type { Activity, HistoryRecord, Run } from './types'

/** One training of any sport, from the app, Strava or both. */
export interface Session {
  at: number
  day: string
  sport: SportKind
  km: number
  minutes: number
  rpe: number | null
  avgHr: number | null
}

export interface LoggedSession extends Session {
  id: string
  name: string
  /** The recorded activity behind it, if any. */
  activityId: string | null
  /** Metres climbed; 0 when unknown. */
  climb: number
}

/** How long a training took: the time in motion when a watch recorded it, otherwise the clock of the app. */
export const secondsOf = (run: Pick<Run, 'activity' | 'elapsed'>): number => run.activity?.movingTime || run.activity?.elapsedTime || run.elapsed || 0

/**
 * All trainings, oldest first. A training in the app and its recorded activity count once: the watch measures, the app
 * knows how it felt. A distance or heart rate filled in by hand wins (`combinedWorkouts`): it was set on purpose.
 */
export function sessions(history: HistoryRecord[], activities: Activity[]): LoggedSession[] {
  return combinedWorkouts(history, activities)
    .map((workout) => {
      const { activity } = workout
      const at = activity?.startedAt ?? workout.startedAt
      return {
        id: workout.id,
        name: workout.name,
        activityId: activity?.id ?? null,
        climb: activity?.elevation ?? 0,
        at,
        day: dayOf(at),
        sport: sportOf(workout),
        km: (workout.distance ?? 0) / 1000,
        minutes: secondsOf(workout) / 60,
        rpe: workout.rpe ?? null,
        avgHr: workout.avgHr ?? null,
      }
    })
    .sort((a, b) => a.at - b.at)
}
