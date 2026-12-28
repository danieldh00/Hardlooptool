import { beforeEach, describe, expect, it } from 'vitest'

import { isoDay, missedTrainings, plansList, shiftPlanning, shiftWeeksNeeded, skipMissed } from '@/domain/app-data'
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

describe('plan of the Coach', () => {
  it('counts a training that was done a day later, and offers the next one that is left', () => {
    localStorage.clear()
    const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]
    const today = isoDay()
    const [late, now] = [Stats.addDays(today, -3), today, Stats.addDays(today, 3)].map((day) => Store.trainings.put({ name: 'Plan wk 1: Loop', planId: 'plan-1', items, plannedDates: [day] }))
    for (const training of [late, now]) Store.history.put({ name: 'Loop', trainingId: training?.id ?? '', startedAt: Date.now(), elapsed: 600, planned: 600, completed: true })
    expect(plansList()).toMatchObject([{ count: 3, finished: 2, next: { d: Stats.addDays(today, 3) } }])
  })
})
