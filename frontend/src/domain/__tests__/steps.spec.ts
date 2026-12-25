import { describe, expect, it } from 'vitest'

import { lowCadence, stepAdvice, stepStats } from '../steps'

/** `minutes` at a constant speed, one sample per second. */
function streams(cadence: number, speed: number, minutes: number) {
  const n = minutes * 60
  return { t: Array.from({ length: n }, (_, i) => i), d: Array.from({ length: n }, (_, i) => i * speed), cad: Array.from({ length: n }, () => cadence) }
}

describe('steps from watch data', () => {
  it('doubles the one-leg figure of Strava and derives the step length', () => {
    const stats = stepStats(streams(82, 2.5, 20), false)
    expect(stats?.cadence).toBe(164)
    expect(stats?.length).toBeCloseTo((2.5 * 60) / 164, 3)
    expect(stats?.perKm).toEqual([164, 164, 164])
  })

  it('keeps a figure that already counts both feet', () => {
    expect(stepStats(streams(172, 3, 10), false)?.cadence).toBe(172)
    expect(stepStats(streams(112, 1.4, 10), true)?.cadence).toBe(112)
  })

  it('ignores standing still and returns null without cadence', () => {
    const run = streams(85, 3, 10)
    run.d = run.d.map((d, i) => (i < 300 ? d : 900))
    expect(stepStats(run, false)?.speed).toBeCloseTo(3, 2)
    expect(stepStats({ t: [0, 1], d: [0, 3], cad: null }, false)).toBeNull()
  })

  it('advises 5 percent more steps only when the cadence is low', () => {
    const low = stepStats(streams(80, 2.6, 20), false)
    const good = stepStats(streams(87, 3, 20), false)
    if (!low || !good) throw new Error('expected stats')
    expect(stepAdvice(low, false).cadence).toBe(168)
    expect(stepAdvice(low, false).length).toBeLessThan(low.length)
    expect(stepAdvice(good, false).cadence).toBe(good.cadence)
  })

  it('expects fewer steps from a tall runner and more from a short one', () => {
    expect(lowCadence(null)).toBe(168)
    expect(lowCadence(1.75)).toBe(168)
    expect(lowCadence(1.95)).toBe(158)
    expect(lowCadence(1.6)).toBe(176)
    const stats = stepStats(streams(82, 2.6, 20), false)
    if (!stats) throw new Error('expected stats')
    expect(stepAdvice(stats, false, 1.95).title).toContain('is een goede maat')
    expect(stepAdvice(stats, false, 1.7).cadence).toBe(172)
  })
})
