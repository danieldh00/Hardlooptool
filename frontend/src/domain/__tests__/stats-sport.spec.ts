import { describe, expect, it } from 'vitest'
import * as Stats from '../stats'
import type { Activity, HistoryRecord } from '../types'

const base = { updatedAt: 1, startedAt: 1_000_000, distance: 5000, movingTime: 1500 }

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
