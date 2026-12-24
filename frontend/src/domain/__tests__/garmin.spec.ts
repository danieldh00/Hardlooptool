import { describe, expect, it } from 'vitest'

import type { GarminDays } from '@/api/garmin'
import { average, buildSeries, daysBetween, latest } from '@/domain/garmin'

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

  it('averages and picks the latest existing value', () => {
    const s = buildSeries(data)
    expect(average(s.restingHr)).toBe(49)
    expect(latest(s.hrv)).toBe(71)
    expect(average(s.batteryLow.slice(1))).toBeNull()
  })
})
