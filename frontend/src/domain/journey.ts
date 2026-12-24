import { sessions } from './sessions'
import type { SportKind } from './sport'
import { addDays } from './stats'
import type { Activity, HistoryRecord, JourneyGoal } from './types'

/** The year goal: how far the kilometres of the chosen sports carry you along a route. */
export interface JourneyTrip {
  day: string
  km: number
}

export interface JourneyProgress {
  km: number
  /** Where you were before the last training. */
  before: number
  last: JourneyTrip | null
  /** Kilometres per week over the last eight weeks (or since the start when that is shorter). */
  perWeek: number
  /** Day of arrival: the real one when the route is finished, otherwise the expected one at this pace. */
  arrival: string | null
  finished: boolean
}

const DAY_MS = 24 * 60 * 60 * 1000

/** All distances of the chosen sports, oldest first. */
export function trips(history: HistoryRecord[], activities: Activity[], sports: SportKind[]): JourneyTrip[] {
  return sessions(history, activities)
    .filter((session) => session.km > 0 && sports.includes(session.sport))
    .map(({ day, km }) => ({ day, km }))
}

/** Average kilometres per week over the last eight weeks before `today`, never counting days before `start`. */
export function weeklyPace(all: JourneyTrip[], today: string, start = ''): number {
  const since = [addDays(today, -55), start].sort()[1] ?? today
  const days = Math.max(7, daysBetween(since, today) + 1)
  const km = all.filter((trip) => trip.day >= since && trip.day <= today).reduce((sum, trip) => sum + trip.km, 0)
  return (km / days) * 7
}

export function journeyProgress(all: JourneyTrip[], goal: JourneyGoal, routeKm: number, today: string): JourneyProgress {
  const counted = all.filter((trip) => trip.day >= goal.start)
  let km = 0
  let arrival: string | null = null
  for (const trip of counted) {
    km += trip.km
    if (km >= routeKm) arrival ??= trip.day
  }
  const last = counted[counted.length - 1] ?? null
  const perWeek = weeklyPace(counted, today, goal.start)
  const finished = arrival !== null
  if (!finished && perWeek > 0.5) arrival = addDays(today, Math.ceil(((routeKm - km) / perWeek) * 7))
  return { km, before: km - (last?.km ?? 0), last, perWeek, arrival, finished }
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS)
}
