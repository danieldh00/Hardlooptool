import { sportOf, type SportKind } from './sport'
import { combinedWorkouts, dayOf } from './stats'
import type { Activity, HistoryRecord } from './types'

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

/** All trainings, oldest first. A training in the app and its Strava activity count once: Strava measures, the app knows how it felt. */
export function sessions(history: HistoryRecord[], activities: Activity[]): Session[] {
  return combinedWorkouts(history, activities)
    .map((workout) => {
      const { activity } = workout
      const at = activity?.startedAt ?? workout.startedAt
      return {
        at,
        day: dayOf(at),
        sport: sportOf(workout),
        km: (activity?.distance ?? workout.distance ?? 0) / 1000,
        minutes: (activity ? activity.movingTime || activity.elapsedTime || 0 : workout.elapsed) / 60,
        rpe: workout.rpe ?? null,
        avgHr: activity?.avgHr ?? workout.avgHr ?? null,
      }
    })
    .sort((a, b) => a.at - b.at)
}
