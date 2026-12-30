import { describe, expect, it } from 'vitest'

import type { GarminDays } from '@/api/garmin'
import type { Run } from '@/domain/types'
import { average, buildSeries, daysBetween, latest, stressWord, vo2maxText } from '@/domain/garmin'

const data: GarminDays = {
  from: '2026-12-01',
  to: '2026-12-03',
  kinds: {
    sleep: {
      '2026-12-02': { sleepTimeSeconds: 27000, deepSleepSeconds: 5400, remSleepSeconds: 5400, lightSleepSeconds: 14400, awakeSleepSeconds: 1800, sleepScores: { overall: { value: 82 } } },
    },
    hrv: { '2026-12-02': { lastNightAvg: 68, baseline: { balancedLow: 60, balancedUpper: 75 } }, '2026-12-03': { lastNightAvg: 71 } },
    stress: { '2026-12-01': { values: { overallStressLevel: 40 } } },
    body_battery: {},
    summary: {
      '2026-12-01': { heartRate: { restingValue: 50 }, bodyBattery: { maxValue: 90, minValue: 20 }, stress: { avgLevel: 30 } },
      '2026-12-03': { heartRate: { restingValue: 48 } },
    },
    vo2max: { '2026-12-01': { vo2MaxValue: 47 } },
  },
}

describe('garmin series', () => {
  it('lists every day of the range', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  })

  it('reads the documented fields and keeps gaps as null', () => {
    const s = buildSeries(data)
    expect(s.restingHr.map((point) => point.value)).toEqual([50, null, 48])
    expect(s.hrv.map((point) => point.value)).toEqual([null, 68, 71])
    expect(s.sleepHours.map((point) => point.value)).toEqual([null, 7.5, null])
    expect(s.sleepScore.map((point) => point.value)).toEqual([null, 82, null])
    expect(s.batteryHigh[0]?.value).toBe(90)
    expect(s.hrvBaseline).toEqual({ low: 60, high: 75 })
    expect(s.stages).toEqual([{ day: '2026-12-02', deep: 1.5, rem: 1.5, light: 4, awake: 0.5 }])
  })

  it('uses the stress series when the daily summary has none', () => {
    const s = buildSeries({ ...data, kinds: { ...data.kinds, summary: {} } })
    expect(s.stress[0]?.value).toBe(40)
  })

  it('reads stress times from either source and ignores a day Garmin could not judge', () => {
    const summary = { '2026-12-01': { stress: { avgLevel: -1, restDurationInMillis: 600_000, lowStressDurationInMillis: 120_000 } } }
    const stress = { '2026-12-02': { values: { overallStressLevel: 30, restStressDuration: 1200, highStressDuration: 60 } } }
    const s = buildSeries({ ...data, kinds: { ...data.kinds, summary, stress } })
    expect(s.stress.map((point) => point.value)).toEqual([null, 30, null])
    expect(s.stressTimes).toEqual([
      { day: '2026-12-01', rest: 10, low: 2, medium: 0, high: 0 },
      { day: '2026-12-02', rest: 20, low: 0, medium: 0, high: 1 },
    ])
  })

  it('keeps the last VO2max on days without one and gives the sleep needed in hours', () => {
    const sleep = { '2026-12-02': { sleepNeed: { actual: 480 }, averageRespirationValue: 14 } }
    const s = buildSeries({ ...data, kinds: { ...data.kinds, sleep } })
    expect(s.vo2max.map((point) => point.value)).toEqual([47, 47, 47])
    expect(s.sleepNeed.map((point) => point.value)).toEqual([null, 8, null])
    expect(s.breathing[1]?.value).toBe(14)
  })

  it('keeps the sleep stages exact and says so when there was no REM', () => {
    const sleep = { '2026-12-02': { deepSleepSeconds: 3660, remSleepSeconds: 120, lightSleepSeconds: 15_900 }, '2026-12-03': { deepSleepSeconds: 3600 } }
    const { stages } = buildSeries({ ...data, kinds: { ...data.kinds, sleep } })
    expect(Math.round((stages[0]?.deep ?? 0) * 60)).toBe(61)
    expect(Math.round((stages[0]?.rem ?? 0) * 60)).toBe(2)
    expect(stages[1]?.rem).toBe(0)
  })

  it('says what a VO2max is worth', () => {
    const runs = (count: number): Run[] => Array.from({ length: count }, (_, i) => ({ id: String(i), name: 'Loop', startedAt: i, elapsed: 1800, activity: { source: 'garmin' } }) as unknown as Run)
    expect(vo2maxText(46.7, runs(1), 1766)).toBe('Je horloge schat je VO2max op 46,7, maar kent je nog maar van 1 training. Bij 46,7 hoort een 5 km in 21:08, en dat past niet bij je trainingen.')
    expect(vo2maxText(34, runs(2), 1766)).toBe('Je horloge schat je VO2max op 34, maar kent je nog maar van 2 trainingen.')
    expect(vo2maxText(46.7, runs(8), 1766)).toContain('Controleer je maximale hartslag')
    expect(vo2maxText(34, runs(8), 1766)).toBe('VO2max volgens je horloge: 34.')
    expect(vo2maxText(34, runs(8), null)).toBe('VO2max volgens je horloge: 34.')
  })

  it('averages and picks the latest existing value', () => {
    const s = buildSeries(data)
    expect(average(s.restingHr)).toBe(49)
    expect(latest(s.hrv)).toBe(71)
    expect(average(s.batteryLow.slice(1))).toBeNull()
  })
})

describe('stress in words', () => {
  it('follows the limits of Garmin', () => {
    expect([25, 26, 51, 76].map(stressWord)).toEqual(['rustig', 'laag', 'gemiddeld', 'hoog'])
  })
})
