import type { Session } from './sessions'
import type { SportKind } from './sport'
import { addDays } from './stats'

/**
 * How the body is doing, estimated from the trainings of all sports. Load of a training = minutes x effort (session RPE,
 * Foster); without a rating the effort follows from the heart rate, or else from the sport. Fitness and fatigue are the
 * usual running averages over 42 and 7 days (Banister). It is a guide, not a measurement.
 */
export const ZONES = ['shoulders', 'core', 'thighs', 'calves'] as const
export type Zone = (typeof ZONES)[number]

const EFFORT: Record<SportKind, number> = { run: 5, ride: 4, swim: 5, walk: 2.5, hike: 3.5, strength: 5, mobility: 2, other: 3 }
/** Share of the load that lands on a muscle group: shoulders, core, thighs, calves. */
const SHARE: Record<SportKind, [number, number, number, number]> = {
  run: [0.1, 0.35, 0.75, 1],
  ride: [0.15, 0.3, 1, 0.45],
  swim: [1, 0.7, 0.3, 0.2],
  walk: [0.05, 0.2, 0.45, 0.6],
  hike: [0.15, 0.35, 0.85, 0.8],
  strength: [0.8, 0.9, 0.8, 0.3],
  mobility: [0.1, 0.25, 0.15, 0.1],
  other: [0.3, 0.3, 0.3, 0.3],
}
/** Muscles lose about half of their fatigue every 28 hours. */
const RECOVERY_HOURS = 40
const FULL_LOAD = 230

export interface HeartLimits {
  rest: number
  max: number
}

export function loadOf(session: Session, heart?: HeartLimits | null): number {
  let effort = session.rpe ?? EFFORT[session.sport]
  if (session.rpe === null && session.avgHr && heart && heart.max > heart.rest) {
    effort = Math.min(10, Math.max(1, ((session.avgHr - heart.rest) / (heart.max - heart.rest)) * 11 - 2))
  }
  return session.minutes * effort
}

/** Fatigue per muscle group right now, 0 (fresh) to 1. */
export function muscleLoad(all: Session[], now: number, heart?: HeartLimits | null): Record<Zone, number> {
  const sum = [0, 0, 0, 0]
  for (const session of all) {
    const hours = (now - session.at) / 3_600_000
    if (hours < 0 || hours > 24 * 10) continue
    const left = loadOf(session, heart) * Math.exp(-hours / RECOVERY_HOURS)
    SHARE[session.sport].forEach((share, index) => {
      sum[index] = (sum[index] ?? 0) + share * left
    })
  }
  const part = (index: number): number => 1 - Math.exp(-(sum[index] ?? 0) / FULL_LOAD)
  return { shoulders: part(0), core: part(1), thighs: part(2), calves: part(3) }
}

export interface FormDay {
  day: string
  fitness: number
  fatigue: number
  /** True from three weeks after the first training: before that there is nothing to compare a day with. */
  settled: boolean
}
const SETTLED_DAYS = 21

/** Fitness and fatigue for the last `days` days, up to and including today. */
export function formCurve(all: Session[], today: string, days = 84, heart?: HeartLimits | null): FormDay[] {
  const perDay = new Map<string, number>()
  for (const session of all) perDay.set(session.day, (perDay.get(session.day) ?? 0) + loadOf(session, heart))
  const out: FormDay[] = []
  // From the first training on: a later start would show everyone a rising line at the left.
  const shownFrom = addDays(today, 1 - days)
  const first = all.reduce((earliest, session) => (session.day < earliest ? session.day : earliest), today)
  const settledFrom = addDays(first, SETTLED_DAYS)
  let fitness = 0
  let fatigue = 0
  for (let day = first < shownFrom ? first : shownFrom; day <= today; day = addDays(day, 1)) {
    const load = perDay.get(day) ?? 0
    fitness += (load - fitness) / 42
    fatigue += (load - fatigue) / 7
    if (day >= shownFrom) out.push({ day, fitness, fatigue, settled: day >= settledFrom })
  }
  return out
}

/** Change in fitness over the curve, in percent; null without enough training at the start. By the week, so that the weekday does not count. */
export function fitnessChange(curve: FormDay[]): number | null {
  const mean = (days: FormDay[]): number => days.reduce((sum, day) => sum + day.fitness, 0) / Math.max(1, days.length)
  const before = mean(curve.slice(0, 7))
  return before < 4 ? null : Math.round((mean(curve.slice(-7)) / before - 1) * 100)
}

export interface Freshness {
  score: number
  title: string
}

/** One number for today: 60 is balance, higher is rested, lower is tired. Null without enough training to compare with. */
export function freshness(curve: FormDay[], body?: { hrv: number; usualHrv: number } | null, sleep?: { hours: number; usual: number } | null): Freshness | null {
  const last = curve[curve.length - 1]
  if (!last?.settled || last.fitness < 4) return null
  let score = 60 + (55 * (last.fitness - last.fatigue)) / Math.max(last.fitness, 15)
  if (body && body.usualHrv > 0) score += Math.max(-12, Math.min(12, (body.hrv / body.usualHrv - 1) * 80))
  // Each hour less sleep than usual costs four points; a long night gives a little back.
  if (sleep) score += Math.max(-12, Math.min(4, (sleep.hours - sleep.usual) * 4))
  score = Math.round(Math.max(5, Math.min(99, score)))
  const title = score >= 75 ? 'Klaar voor tempo' : score >= 48 ? 'Klaar voor een gewone training' : score >= 28 ? 'Houd het rustig' : 'Neem een rustdag'
  return { score, title }
}

/** This training against the usual one of the six weeks before it; null with fewer than four to compare with. */
export function loadCompared(session: Session, all: Session[], heart?: HeartLimits | null): 'much' | 'more' | 'usual' | 'less' | null {
  const before = all.filter((item) => item.at < session.at && item.day >= addDays(session.day, -42)).map((item) => loadOf(item, heart)).sort((a, b) => a - b)
  const usual = before[Math.floor(before.length / 2)] ?? 0
  if (before.length < 4 || usual <= 0) return null
  const part = loadOf(session, heart) / usual
  return part > 2 ? 'much' : part > 1.25 ? 'more' : part < 0.75 ? 'less' : 'usual'
}
