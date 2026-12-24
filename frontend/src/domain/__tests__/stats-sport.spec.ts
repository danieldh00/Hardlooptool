import { describe, expect, it } from 'vitest'
import * as Stats from '../stats'
import type { Activity } from '../types'

const base = { updatedAt: 1, startedAt: 1_000_000, distance: 5000, movingTime: 1500 }

describe('combinedRuns', () => {
  it('ignores activities of other sports', () => {
    const activities = [
      { ...base, id: 'strava-1', name: 'Loop', sport: 'Run' },
      { ...base, id: 'strava-2', name: 'Fietsen', sport: 'Ride', startedAt: 2_000_000 },
    ] as unknown as Activity[]
    expect(Stats.combinedRuns([], activities).map((r) => r.id)).toEqual(['strava-1'])
  })
})
