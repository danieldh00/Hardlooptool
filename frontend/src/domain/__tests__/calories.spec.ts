import { describe, expect, it } from 'vitest'

import { caloriesOf, metOf } from '../calories'
import type { Activity, Run } from '../types'

const run = (extra: Partial<Run> = {}): Run => ({ id: 'a', name: 'Loopje', startedAt: 1, elapsed: 3600, ...extra })
const activity = (extra: Partial<Activity>): Activity => ({ id: 's', updatedAt: 1, name: 'x', startedAt: 1, distance: 9900, movingTime: 3600, elapsedTime: 3700, ...extra })

describe('calories', () => {
  it('takes what Strava reports, without needing a weight', () => {
    expect(caloriesOf(run({ activity: activity({ calories: 612 }) }), null)).toEqual({ kcal: 612, estimated: false })
  })

  it('estimates from weight, time and speed when Strava has none', () => {
    expect(caloriesOf(run({ activity: activity({ calories: 0 }) }), 80)).toEqual({ kcal: 740, estimated: true })
    expect(caloriesOf(run({ sport: 'strength', elapsed: 1800 }), 80)).toEqual({ kcal: 140, estimated: true })
  })

  it('says nothing without a weight or for a false start', () => {
    expect(caloriesOf(run(), null)).toBeNull()
    expect(caloriesOf(run({ elapsed: 20 }), 80)).toBeNull()
  })

  it('goes up with speed and stays inside the table', () => {
    expect(metOf('run', 9.5)).toBeCloseTo(9.15)
    expect(metOf('run', 3)).toBe(3.3)
    expect(metOf('run', 30)).toBe(18.5)
    expect(metOf('hike', 4)).toBe(5.3)
    expect(metOf('ride', null)).toBe(7)
  })
})
