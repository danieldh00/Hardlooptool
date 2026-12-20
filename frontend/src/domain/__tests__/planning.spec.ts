import { beforeEach, describe, expect, it } from 'vitest'

import { isoDay, missedTrainings, shiftPlanning, shiftWeeksNeeded, skipMissed } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { Store } from '@/domain/storage'

const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]

describe('missed trainings', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('shifts missed and upcoming days by whole weeks, keeping times and past runs', () => {
    const today = isoDay()
    const missedDay = Stats.addDays(today, -3)
    const nextDay = Stats.addDays(today, 2)
    const record = Store.trainings.put({ name: 'A', items, plannedDates: [missedDay, nextDay], plannedTimes: { [nextDay]: '18:30' } })
    expect(missedTrainings(today).map((m) => m.day)).toEqual([missedDay])
    expect(shiftWeeksNeeded(missedTrainings(today), today)).toBe(1)
    expect(shiftPlanning(1, today)).toBe(2)
    const moved = Store.trainings.get(record.id)
    expect(moved?.plannedDates).toEqual([Stats.addDays(missedDay, 7), Stats.addDays(nextDay, 7)])
    expect(moved?.plannedTimes).toEqual({ [Stats.addDays(nextDay, 7)]: '18:30' })
  })

  it('skips only the missed days', () => {
    const today = isoDay()
    const missedDay = Stats.addDays(today, -2)
    const nextDay = Stats.addDays(today, 3)
    const record = Store.trainings.put({ name: 'B', items, plannedDates: [missedDay, nextDay] })
    expect(skipMissed(today)).toBe(1)
    expect(Store.trainings.get(record.id)?.plannedDates).toEqual([nextDay])
  })
})
