import { hasDistance, type SportKind } from './sport'
import { dayOf } from './stats'
import type { Run } from './types'

/** Progress in one sport: months, bests and this year against last year. */

/** From this distance on an average speed counts as a best, so a ride to the shop does not. */
const FROM: Partial<Record<SportKind, number>> = { ride: 10_000, swim: 400, walk: 3_000, hike: 5_000 }

export interface SportBest {
  kind: 'far' | 'long' | 'fast' | 'high'
  value: number
  workout: Run
}

export interface SportProgress {
  months: { month: string; km: number; minutes: number; count: number; /** Metres per second. */ speed: number | null }[]
  bests: SportBest[]
  year: { km: number; minutes: number; count: number }
  /** The same days of last year; null without any training then. */
  before: { km: number; minutes: number; count: number } | null
}

const seconds = (workout: Run): number => workout.activity?.movingTime || workout.elapsed
const total = (list: Run[]): { km: number; minutes: number; count: number } => ({
  km: list.reduce((sum, workout) => sum + (workout.distance ?? 0), 0) / 1000,
  minutes: list.reduce((sum, workout) => sum + seconds(workout), 0) / 60,
  count: list.length,
})

export function sportProgress(workouts: Run[], sport: SportKind, today: string, count = 6): SportProgress {
  const list = workouts.filter((workout) => workout.sport === sport).map((workout) => ({ workout, day: dayOf(workout.startedAt) }))
  const [year = 0, month = 1] = today.split('-').map(Number)
  const months = Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7)
    const own = list.filter((item) => item.day.startsWith(date)).map((item) => item.workout)
    const paced = own.filter((workout) => workout.distance && seconds(workout) > 0)
    const time = paced.reduce((sum, workout) => sum + seconds(workout), 0)
    return { month: date, ...total(own), speed: time > 0 ? paced.reduce((sum, workout) => sum + (workout.distance ?? 0), 0) / time : null }
  })

  const bests: SportBest[] = []
  const add = (kind: SportBest['kind'], value: (workout: Run) => number): void => {
    let best: SportBest | null = null
    for (const { workout } of list) {
      const now = value(workout)
      if (now > 0 && (!best || now > best.value)) best = { kind, value: now, workout }
    }
    if (best) bests.push(best)
  }
  if (hasDistance(sport)) {
    add('far', (workout) => workout.distance ?? 0)
    add('fast', (workout) => ((workout.distance ?? 0) >= (FROM[sport] ?? 1000) && seconds(workout) > 0 ? (workout.distance ?? 0) / seconds(workout) : 0))
  }
  add('long', seconds)
  if (sport !== 'swim') add('high', (workout) => (workout.activity?.elevation ?? 0) >= 50 ? (workout.activity?.elevation ?? 0) : 0)

  const lastYear = String(year - 1)
  const until = `${lastYear}${today.slice(4)}`
  const before = list.filter((item) => item.day.startsWith(lastYear) && item.day <= until).map((item) => item.workout)
  return { months, bests, year: total(list.filter((item) => item.day.startsWith(String(year))).map((item) => item.workout)), before: before.length > 0 ? total(before) : null }
}
