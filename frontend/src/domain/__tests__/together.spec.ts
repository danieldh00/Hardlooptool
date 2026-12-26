import { describe, expect, it } from 'vitest'

import { comparable, heartAt, heartOnClock, trainedTogether } from '../together'
import type { Run } from '../types'

const START = Date.UTC(2026, 11, 28, 18)
const run = (id: string, minutes: number, elapsed: number): Run => ({ id, name: id, startedAt: START + minutes * 60_000, elapsed })
const workout = { startedAt: START, seconds: 1800 }

describe('trainedTogether', () => {
  it('finds the training of the same moment, also when it started a bit later', () => {
    expect(trainedTogether(workout, [run('gisteren', -1440, 1800), run('samen', 4, 2400)])?.id).toBe('samen')
  })
  it('takes the one that overlaps most and leaves out a short overlap', () => {
    expect(trainedTogether(workout, [run('half', 14, 1800), run('heel', 1, 1800)])?.id).toBe('heel')
    expect(trainedTogether(workout, [run('erna', 25, 1800)])).toBeNull()
  })
  it('keeps trainings from Strava away from the other person', () => {
    const strava: Run = { ...run('h', 0, 1800), activity: { id: 'strava-1' } as Run['activity'] }
    expect(comparable([strava], true)).toEqual([])
    expect(comparable([strava], false)).toEqual([strava])
  })
})

describe('heart rates on one clock', () => {
  it('shifts by the start and reads the nearest beat', () => {
    const points = heartOnClock({ t: [0, 10, 20], d: [0, 1, 2], hr: [100, null, 120] }, START + 60_000, START)
    expect(points).toEqual([{ t: 60, hr: 100 }, { t: 80, hr: 120 }])
    expect(heartAt(points, 72)).toBe(120)
    expect(heartAt(points, 200)).toBeNull()
  })
})
