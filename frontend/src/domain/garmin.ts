import type { GarminDays } from '@/api/garmin'

/** One value per day for a chart; null when Garmin gave nothing for that day. */
export interface DayPoint {
  day: string
  value: number | null
}

export interface StressTimes {
  rest: number
  low: number
  medium: number
  high: number
}

export interface GarminSeries {
  restingHr: DayPoint[]
  hrv: DayPoint[]
  hrvBaseline: { low: number; high: number } | null
  sleepHours: DayPoint[]
  sleepScore: DayPoint[]
  stress: DayPoint[]
  batteryHigh: DayPoint[]
  batteryLow: DayPoint[]
  /** Minutes on the day per level, and Body Battery at the last measurement. */
  stressTimes: ({ day: string } & StressTimes)[]
  batteryNow: DayPoint[]
  /** Hours of sleep the watch thinks were needed for that night. */
  sleepNeed: DayPoint[]
  /** Breaths per minute asleep. */
  breathing: DayPoint[]
  /** Only measured on training days: a day without keeps the last value. */
  vo2max: DayPoint[]
  stages: { day: string; deep: number; rem: number; light: number; awake: number }[]
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function field(source: unknown, ...path: string[]): unknown {
  let current = source
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

/** All days from `from` to `to` (inclusive, `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  const end = Date.parse(`${to}T00:00:00Z`)
  for (let time = Date.parse(`${from}T00:00:00Z`); time <= end; time += 86_400_000) {
    out.push(new Date(time).toISOString().slice(0, 10))
  }
  return out
}

function carried(points: DayPoint[]): DayPoint[] {
  let last: number | null = null
  return points.map(({ day, value }) => {
    last = value ?? last
    return { day, value: last }
  })
}

/** Garmin's own limits: up to 25 is rest, up to 50 low, up to 75 medium. */
export function stressWord(level: number): string {
  return level <= 25 ? 'rustig' : level <= 50 ? 'laag' : level <= 75 ? 'gemiddeld' : 'hoog'
}

/** Chart series from the stored days. Field names follow the Garmin Personal API documentation. */
export function buildSeries(data: GarminDays): GarminSeries {
  const days = daysBetween(data.from, data.to)
  const { sleep, hrv, stress, summary, vo2max } = data.kinds
  const points = (read: (day: string) => unknown): DayPoint[] => days.map((day) => ({ day, value: num(read(day)) }))
  const hours = (seconds: unknown): number | null => {
    const value = num(seconds)
    return value === null ? null : Math.round((value / 3600) * 10) / 10
  }
  const lastHrv = [...days].reverse().map((day) => field(hrv[day], 'baseline')).find((baseline) => baseline !== undefined)
  const low = num(field(lastHrv, 'balancedLow'))
  const high = num(field(lastHrv, 'balancedUpper'))
  return {
    restingHr: points((day) => field(summary[day], 'heartRate', 'restingValue')),
    hrv: points((day) => field(hrv[day], 'lastNightAvg')),
    hrvBaseline: low !== null && high !== null ? { low, high } : null,
    sleepHours: days.map((day) => ({ day, value: hours(field(sleep[day], 'sleepTimeSeconds')) })),
    sleepScore: points((day) => field(sleep[day], 'sleepScores', 'overall', 'value')),
    // Garmin sends -1 or -2 for a day it could not judge.
    stress: points((day) => [field(summary[day], 'stress', 'avgLevel'), field(stress[day], 'values', 'overallStressLevel')].find((value) => (num(value) ?? -1) >= 0)),
    stressTimes: days.flatMap((day) => {
      const minutes = (level: string): number => {
        const millis = num(field(summary[day], 'stress', `${level}DurationInMillis`))
        return Math.max(0, millis === null ? (num(field(stress[day], 'values', `${level}Duration`)) ?? 0) / 60 : millis / 60_000)
      }
      // The two sources write "rest" differently.
      const rest = minutes('rest') || minutes('restStress')
      const times = { rest, low: minutes('lowStress'), medium: minutes('mediumStress'), high: minutes('highStress') }
      return times.rest + times.low + times.medium + times.high > 0 ? [{ day, ...times }] : []
    }),
    batteryNow: points((day) => field(summary[day], 'bodyBattery', 'latestValue')),
    sleepNeed: days.map((day) => {
      const minutes = num(field(sleep[day], 'sleepNeed', 'actual'))
      return { day, value: minutes !== null && minutes > 0 ? minutes / 60 : null }
    }),
    breathing: points((day) => field(sleep[day], 'averageRespirationValue')),
    vo2max: carried(points((day) => field(vo2max[day], 'vo2MaxPreciseValue') ?? field(vo2max[day], 'vo2MaxValue'))),
    batteryHigh: points((day) => field(summary[day], 'bodyBattery', 'maxValue')),
    batteryLow: points((day) => field(summary[day], 'bodyBattery', 'minValue')),
    stages: days.flatMap((day) => {
      const record = sleep[day]
      const deep = hours(field(record, 'deepSleepSeconds'))
      const rem = hours(field(record, 'remSleepSeconds'))
      const light = hours(field(record, 'lightSleepSeconds'))
      if (deep === null && rem === null && light === null) return []
      return [{ day, deep: deep ?? 0, rem: rem ?? 0, light: light ?? 0, awake: hours(field(record, 'awakeSleepSeconds')) ?? 0 }]
    }),
  }
}

/** Mean of the values that exist, rounded to one decimal; null without values. */
export function average(points: DayPoint[]): number | null {
  const values = points.flatMap((point) => (point.value === null ? [] : [point.value]))
  return values.length === 0 ? null : Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
}

/** Latest value that exists. */
export function latest(points: DayPoint[]): number | null {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const value = points[index]?.value ?? null
    if (value !== null) return value
  }
  return null
}
