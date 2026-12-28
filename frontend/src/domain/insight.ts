import { formCurve, loadOf, type FormDay, type HeartLimits } from './condition'
import type { LoggedSession, Session } from './sessions'
import type { SportKind } from './sport'
import { addDays, weekStart } from './stats'
import type { TrainingGoal } from './types'

/** The training log, goals, totals against earlier periods, and the form of the coming weeks. */

export type Measure = 'km' | 'hours' | 'count' | 'climb'

export function amountOf(session: LoggedSession, measure: Measure): number {
  if (measure === 'km') return session.km
  if (measure === 'hours') return session.minutes / 60
  return measure === 'climb' ? session.climb : 1
}

// ---------- log ----------

export interface LogWeek {
  start: string
  days: { day: string; items: LoggedSession[] }[]
  km: number
  minutes: number
  count: number
}

/** Weeks from this one back to the first training, newest first, empty weeks included. */
export function logWeeks(all: LoggedSession[], today: string): LogWeek[] {
  const perDay = new Map<string, LoggedSession[]>()
  for (const session of all) perDay.set(session.day, [...(perDay.get(session.day) ?? []), session])
  const first = weekStart(all.reduce((min, session) => (session.day < min ? session.day : min), today))
  const out: LogWeek[] = []
  for (let start = weekStart(today); start >= first; start = addDays(start, -7)) {
    const days = Array.from({ length: 7 }, (_, index) => {
      const day = addDays(start, index)
      return { day, items: perDay.get(day) ?? [] }
    })
    const items = days.flatMap((day) => day.items)
    out.push({ start, days, km: items.reduce((sum, item) => sum + item.km, 0), minutes: items.reduce((sum, item) => sum + item.minutes, 0), count: items.length })
  }
  return out
}

// ---------- periods ----------

export type Period = TrainingGoal['period']

export function periodStart(day: string, period: Period): string {
  return period === 'week' ? weekStart(day) : period === 'month' ? `${day.slice(0, 7)}-01` : `${day.slice(0, 4)}-01-01`
}
export function nextPeriod(start: string, period: Period): string {
  return period === 'week' ? addDays(start, 7) : periodStart(addDays(start, period === 'month' ? 31 : 366), period)
}
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

// ---------- goals ----------

export interface GoalProgress {
  done: number
  /** Share of the goal that is done, and share that fits this day of the period. */
  part: number
  pace: number
  daysLeft: number
  /** The periods before this one, oldest first, never from before the first training. */
  past: { start: string; done: number; met: boolean }[]
  /** Periods in a row that were met, up to now; the current one only counts once it is met. */
  streak: number
}

export function goalProgress(goal: TrainingGoal, all: LoggedSession[], today: string, back = 8): GoalProgress {
  const own = all.filter((session) => goal.sport === null || session.sport === goal.sport)
  const total = (from: string, to: string): number => own.filter((session) => session.day >= from && session.day < to).reduce((sum, session) => sum + amountOf(session, goal.measure), 0)
  const start = periodStart(today, goal.period)
  const end = nextPeriod(start, goal.period)
  const done = total(start, end)
  const first = own.reduce((min, session) => (session.day < min ? session.day : min), today)

  const past: GoalProgress['past'] = []
  let streak = done >= goal.target ? 1 : 0
  let unbroken = true
  for (let from = periodStart(addDays(start, -1), goal.period), to = start; to > first; to = from, from = periodStart(addDays(from, -1), goal.period)) {
    const sum = total(from, to)
    const met = sum >= goal.target
    if (unbroken && met) streak++
    else unbroken = false
    if (past.length < back) past.unshift({ start: from, done: sum, met })
    if (!unbroken && past.length >= back) break
  }
  const days = daysBetween(start, end)
  return { done, part: done / goal.target, pace: (daysBetween(start, today) + 1) / days, daysLeft: daysBetween(today, end) - 1, past, streak }
}

// ---------- this period against earlier ones ----------

export interface Total {
  start: string
  /** Running total per day of the period; the current period stops at today. */
  values: number[]
  /** Total up to the same day as today, and of the whole period. */
  sameDay: number
  total: number
}

/** The current month or year and the ones before it, newest first. Earlier periods without any training are left out. */
export function runningTotals(all: LoggedSession[], period: 'month' | 'year', measure: Measure, today: string, count = 4): Total[] {
  const perDay = new Map<string, number>()
  for (const session of all) perDay.set(session.day, (perDay.get(session.day) ?? 0) + amountOf(session, measure))
  const out: Total[] = []
  let start = periodStart(today, period)
  const passed = daysBetween(start, today)
  for (let i = 0; i < count; i++) {
    const end = i === 0 ? addDays(today, 1) : nextPeriod(start, period)
    const values: number[] = []
    let sum = 0
    for (let day = start; day < end; day = addDays(day, 1)) {
      sum += perDay.get(day) ?? 0
      values.push(sum)
    }
    if (i === 0 || sum > 0) out.push({ start, values, sameDay: values[Math.min(passed, values.length - 1)] ?? 0, total: sum })
    start = periodStart(addDays(start, -1), period)
  }
  return out
}

// ---------- form ----------

export interface PlannedLoad {
  day: string
  sport: SportKind
  minutes: number
}

/** The curve up to today, then `ahead` days further with the planned trainings (none planned = rest). */
export function formAhead(all: Session[], planned: PlannedLoad[], today: string, days: number, ahead: number, heart?: HeartLimits | null): FormDay[] {
  const future: Session[] = planned
    .filter((item) => item.day > today && item.day <= addDays(today, ahead))
    .map((item) => ({ at: Date.parse(`${item.day}T12:00:00Z`), day: item.day, sport: item.sport, km: 0, minutes: item.minutes, rpe: null, avgHr: null }))
  return formCurve([...all, ...future], addDays(today, ahead), days + ahead, heart)
}

export type FormState = 'rested' | 'fresh' | 'even' | 'building' | 'strained'

/** Form as a share of fitness: how rested you are compared with what you are used to. */
export function formState(day: FormDay): FormState | null {
  if (!day.settled || day.fitness < 4) return null
  const share = (day.fitness - day.fatigue) / day.fitness
  return share > 0.3 ? 'rested' : share > 0.08 ? 'fresh' : share > -0.12 ? 'even' : share > -0.4 ? 'building' : 'strained'
}

/** Load of a week: the sum of its trainings, for the line under the chart. */
export const weekLoad = (all: Session[], start: string, heart?: HeartLimits | null): number =>
  Math.round(all.filter((session) => session.day >= start && session.day < addDays(start, 7)).reduce((sum, session) => sum + loadOf(session, heart), 0))
