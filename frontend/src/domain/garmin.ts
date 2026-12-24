import type { GarminDays } from '@/api/garmin'

/** One value per day for a chart; null when Garmin gave nothing for that day. */
export interface DayPoint {
  day: string
  value: number | null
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

/** Chart series from the stored days. Field names follow the Garmin Personal API documentation. */
export function buildSeries(data: GarminDays): GarminSeries {
  const days = daysBetween(data.from, data.to)
  const { sleep, hrv, stress, summary } = data.kinds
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
    stress: points((day) => field(summary[day], 'stress', 'avgLevel') ?? field(stress[day], 'values', 'overallStressLevel')),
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
