import { sportFromProvider, sportOf, type SportKind } from './sport'
import { dayOf } from './stats'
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

const SAME_TRAINING_MS = 20 * 60 * 1000

/** All trainings, oldest first. A training in the app and its Strava activity count once: Strava measures, the app knows how it felt. */
export function sessions(history: HistoryRecord[], activities: Activity[]): Session[] {
  const free = new Set(history.filter((record) => !record.deleted))
  const out: Session[] = []
  for (const activity of activities) {
    if (activity.deleted) continue
    let own: HistoryRecord | null = null
    for (const record of free) {
      if (record.activityId === activity.id || Math.abs(activity.startedAt - record.startedAt) <= SAME_TRAINING_MS) {
        own = own ?? record
        free.delete(record)
      }
    }
    out.push({
      at: activity.startedAt,
      day: dayOf(activity.startedAt),
      sport: sportFromProvider(activity.sport ?? 'Run'),
      km: activity.distance / 1000,
      minutes: (activity.movingTime || activity.elapsedTime || 0) / 60,
      rpe: own?.rpe ?? null,
      avgHr: activity.avgHr ?? own?.avgHr ?? null,
    })
  }
  for (const record of free) {
    out.push({ at: record.startedAt, day: dayOf(record.startedAt), sport: sportOf(record), km: (record.distance ?? 0) / 1000, minutes: record.elapsed / 60, rpe: record.rpe ?? null, avgHr: record.avgHr ?? null })
  }
  return out.sort((a, b) => a.at - b.at)
}
