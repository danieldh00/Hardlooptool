import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

import * as progress from '../progress'
import type { RunInput } from '../progress'
import * as workout from '../workout'

/* eslint-disable @typescript-eslint/no-explicit-any */
const load = createRequire(import.meta.url)
const oldProgress: any = load('../../../../hardlopen/frontend/js/progress.js')
const oldWorkout: any = load('../../../../hardlopen/frontend/js/workout.js')

const now = Date.UTC(2026, 11, 10, 12)
const dayMs = 86400000
const runs: RunInput[] = [
  { id: 'a', updatedAt: 1, trainingId: 't1', startedAt: now - 2 * dayMs, elapsed: 1800, planned: 1800, completed: true, distance: 5000, avgHr: 150 },
  { id: 'b', updatedAt: 1, trainingId: 't1', startedAt: now - 9 * dayMs, elapsed: 3000, planned: 3000, completed: true, distance: 8000, avgHr: 148 },
  { id: 'c', updatedAt: 1, trainingId: 't2', startedAt: now - 20 * dayMs, elapsed: 1700, planned: 1700, completed: true, distance: 5000, avgHr: 155 },
  { id: 'd', updatedAt: 1, trainingId: null, startedAt: now - 40 * dayMs, elapsed: 3300, planned: 3300, completed: true, distance: 10000, avgHr: 152 },
  { id: 'e', updatedAt: 1, trainingId: null, startedAt: now - 70 * dayMs, elapsed: 600, planned: 600, completed: true, distance: 1000, avgHr: null },
  { id: 'f', updatedAt: 1, trainingId: null, startedAt: now - 100 * dayMs, elapsed: 20, planned: 20, completed: true, distance: 30000 },
  { id: 'g', updatedAt: 1, trainingId: null, startedAt: now - 3 * dayMs, elapsed: 900, planned: 900, completed: true, distance: 2000, avgHr: 160, deleted: true },
  { id: 'h', updatedAt: 1, trainingId: null, startedAt: now - 5 * dayMs, elapsed: 2000, planned: 2000, completed: true, distance: null },
] as unknown as RunInput[]
const profile = { maxHr: 190, restHr: 55 }

describe('progress', () => {
  it('matches the legacy metrics, records, trend, prediction and summary', () => {
    for (const run of runs) expect(progress.metrics(run)).toEqual(oldProgress.metrics(run))
    expect(progress.records(runs, { now })).toEqual(oldProgress.records(runs, { now }))
    const options = { profile, now, months: 6, timeZone: 'Europe/Amsterdam' }
    expect(progress.efficiencyTrend(runs, options)).toEqual(oldProgress.efficiencyTrend(runs, options))
    expect(progress.prediction(runs, options)).toEqual(oldProgress.prediction(runs, options))
    expect(progress.vdotTrend(runs, options)).toEqual(oldProgress.vdotTrend(runs, options))
    expect(progress.summary(runs, options)).toEqual(oldProgress.summary(runs, options))
    expect(progress.summary([], { now })).toEqual(oldProgress.summary([], { now }))
    expect(progress.referenceHr(profile)).toEqual(oldProgress.referenceHr(profile))
  })

  it('adds the marathon on the clock, so a run with long breaks does not win', () => {
    const run = (id: string, distance: number, movingTime: number, elapsedTime: number, bestEfforts: Record<string, number> | null = null) =>
      ({ id, name: id, startedAt: now - 9 * dayMs, elapsed: movingTime, distance, avgHr: null, activity: { movingTime, elapsedTime, bestEfforts } }) as unknown as RunInput
    const marathon = (list: RunInput[]) => progress.records(list, { now }).find((record) => record.label === 'Marathon')
    const breaks = run('breaks', 43750, 15200, 20600)
    const steady = run('steady', 42770, 15000, 15800)
    expect(marathon([breaks, steady])).toMatchObject({ time: 15588, exact: true, run: { id: 'steady' } })
    expect(marathon([breaks, run('steady', 42770, 15000, 15800, { 42195: 15570 })])).toMatchObject({ time: 15570, effort: true })
    expect(marathon([run('short', 41200, 14000, 14000)])).toBeUndefined()
  })

  it('predicts from the fastest stretch of an interval training, not from its average with the recoveries', () => {
    const intervals = { id: 'i', name: '6 x 400 m', startedAt: now - dayMs, elapsed: 2310, distance: 6225, avgHr: 171, activity: { movingTime: 2301, elapsedTime: 2310, bestEfforts: { 400: 113, 1000: 310, 5000: 1766 } } } as unknown as RunInput
    const whole = { ...intervals, activity: { movingTime: 2301, elapsedTime: 2310, bestEfforts: null } } as unknown as RunInput
    expect(progress.prediction([whole], { now })?.time).toBe(1826)
    expect(progress.prediction([intervals], { now })).toMatchObject({ time: 1766, run: { meters: 5000, seconds: 1766, stretch: true } })
    expect(progress.vdotTrend([intervals], { now, months: 1 })[0]?.vdot).toBe(31.5)
    const jump = { ...intervals, activity: { movingTime: 2301, elapsedTime: 2310, bestEfforts: { 3000: 300 } } } as unknown as RunInput
    expect(progress.prediction([jump], { now })?.time).toBe(1826)
  })

  it('matches the legacy steady-run filter', () => {
    const trainings = [
      { id: 't1', updatedAt: 1, name: 'T1', items: [{ type: 'step', kind: 'run', duration: 3600 }] },
      { id: 't2', updatedAt: 1, name: 'T2', items: [{ type: 'step', kind: 'run', duration: 60 }, { type: 'step', kind: 'walk', duration: 60 }] },
    ] as workout.TrainingRecord[]
    const filter = progress.steadyFilter(trainings, workout.findPreset)
    const oldFilter = oldProgress.steadyFilter(trainings, oldWorkout.findPreset)
    for (const run of runs) expect(filter(run)).toBe(oldFilter(run))
    const options = { profile, now, isSteady: filter }
    const oldOptions = { profile, now, isSteady: oldFilter }
    expect(progress.efficiencyTrend(runs, options)).toEqual(oldProgress.efficiencyTrend(runs, oldOptions))
  })
})
