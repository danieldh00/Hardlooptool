import { describe, expect, it } from 'vitest'
import { warnings } from '../coach'
import * as Stats from '../stats'
import type { Activity, HistoryRecord, Run, TrainingRecord } from '../types'

const base = { updatedAt: 1, startedAt: 1_000_000, distance: 5000, movingTime: 1500 }

describe('planned trainings', () => {
  const at = Date.parse('2026-12-08T09:00:00Z')
  const training = { id: 'copy-1', updatedAt: 1, name: 'Week 1', fromPreset: 'souplesse-w1-a', plannedDates: ['2026-12-08'], items: [{ type: 'step', kind: 'run', duration: 1800 }] } as unknown as TrainingRecord

  it('counts a planned copy as done when it is stored as the example', () => {
    const done = Stats.plannedDone([{ trainingId: 'preset-souplesse-w1-a', startedAt: at }], 'Europe/Amsterdam')
    expect(done(training, '2026-12-08')).toBe(true)
    expect(done(training, '2026-12-09')).toBe(false)
    expect(done({ id: 'preset-souplesse-w1-a' }, '2026-12-08')).toBe(true)
  })

  it('never suggests another sport for a run', () => {
    const swim = { ...training, sport: 'swim' } as TrainingRecord
    const suggest = (trainings: TrainingRecord[]) => Stats.suggestLink({ day: '2026-12-08', trainings, timeZone: 'Europe/Amsterdam' })
    expect(suggest([swim])).toBeNull()
    expect(suggest([swim, training])).toEqual({ trainingId: 'copy-1' })
  })

  it('warns about more running only for planned runs', () => {
    const history = [2, 9, 16, 23].map((days) => ({ id: String(days), startedAt: at - days * 86_400_000, elapsed: 2400, rpe: 3 })) as unknown as Run[]
    const ride = { ...training, sport: 'ride', plannedDates: ['2026-12-09'], items: [{ type: 'step', kind: 'run', duration: 10_800 }] } as unknown as TrainingRecord
    const codes = (trainings: TrainingRecord[]) => warnings({ history, trainings, today: '2026-12-08', timeZone: 'Europe/Amsterdam' }).map((w) => w.code)
    expect(codes([{ ...ride, sport: 'run' }])).toContain('planned')
    expect(codes([ride])).not.toContain('planned')
  })
})

describe('combinedRuns', () => {
  it('ignores activities of other sports', () => {
    const activities = [
      { ...base, id: 'strava-1', name: 'Loop', sport: 'Run' },
      { ...base, id: 'strava-2', name: 'Fietsen', sport: 'Ride', startedAt: 2_000_000 },
    ] as unknown as Activity[]
    expect(Stats.combinedRuns([], activities).map((r) => r.id)).toEqual(['strava-1'])
  })

  it('keeps a hand-logged ride out of the runs, and joins trainings per sport', () => {
    const activities = [
      { ...base, id: 'strava-1', name: 'Loop', sport: 'Run' },
      { ...base, id: 'strava-2', name: 'Rit naar de baan', sport: 'Ride', startedAt: base.startedAt - 600_000 },
    ] as unknown as Activity[]
    const history = [
      { id: 'a', name: 'Rit', sport: 'ride', startedAt: base.startedAt - 540_000, elapsed: 900 },
      { id: 'b', name: 'Kracht', sport: 'strength', startedAt: base.startedAt + 9_000_000, elapsed: 1800 },
    ] as unknown as HistoryRecord[]
    expect(Stats.combinedRuns(history, activities).map((r) => r.id)).toEqual(['strava-1'])
    const all = Stats.combinedWorkouts(history, activities)
    expect(all.map((r) => [r.id, r.sport, r.activity?.id])).toEqual([
      ['strava-1', 'run', 'strava-1'],
      ['a', 'ride', 'strava-2'],
      ['b', 'strength', undefined],
    ])
  })
})
