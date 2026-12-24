import { describe, expect, it } from 'vitest'
import { isSport, sportFromProvider, sportOf } from '../sport'

describe('sport', () => {
  it('maps provider names', () => {
    const cases: Array<[string | null, string]> = [
      ['Run', 'run'], ['TrailRun', 'run'], ['treadmill_running', 'run'], ['MountainBikeRide', 'ride'],
      ['road_biking', 'ride'], ['lap_swimming', 'swim'], ['Walk', 'walk'], ['hiking', 'hike'],
      ['WeightTraining', 'strength'], ['Yoga', 'mobility'], ['Rowing', 'other'], [null, 'other'],
    ]
    for (const [name, sport] of cases) expect(sportFromProvider(name)).toBe(sport)
  })
  it('defaults a record without sport to run', () => {
    expect(sportOf({})).toBe('run')
    expect(sportOf({ sport: 'walk' })).toBe('walk')
    expect(sportOf({ sport: 'nonsense' })).toBe('run')
    expect(isSport('hike')).toBe(true)
  })
})
