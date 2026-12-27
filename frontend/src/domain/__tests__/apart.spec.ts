import { describe, expect, it } from 'vitest'

import { apartOf, apartText, hasRoute, metersApart, placeAt } from '../apart'

const ZERO = Date.UTC(2026, 11, 28, 18)
const north = (meters: number): [number, number] => [52.4 + meters / 111_195, 5.8]
/** `where(t)` gives metres north of the start, once every five seconds. */
const person = (where: (t: number) => number, startedAt = ZERO) => {
  const t = Array.from({ length: 61 }, (_, index) => index * 5)
  return { startedAt, streams: { t, d: t, ll: t.map((second) => north(where(second))) } }
}

describe('two people on one map', () => {
  it('reads the distance at the same moment of the clock, not of each training', () => {
    const early = person((t) => t * 3)
    const late = person((t) => t * 3 + 180, ZERO + 60_000)
    expect(metersApart(early, late, ZERO, 100)).toBeCloseTo(0, 0)
    expect(metersApart(early, late, ZERO, 30)).toBeNull()
  })
  it('finds the furthest moment and leaves out a single jump of the GPS', () => {
    const still = person(() => 0)
    const other = person((t) => (t === 50 ? 900 : t >= 200 && t <= 240 ? 80 : 5))
    const apart = apartOf(still, other, ZERO, 300)
    expect(apart?.furthest.meters).toBeCloseTo(80, 0)
    expect(apart?.furthest.t).toBe(200)
    expect(apart?.together).toBeCloseTo(52 / 61, 2)
  })
  it('knows no place without a route or in a long silence', () => {
    const none = { startedAt: ZERO, streams: { t: [0, 5], d: [0, 5] } }
    expect(hasRoute(none)).toBe(false)
    expect(hasRoute(person(() => 0))).toBe(true)
    expect(apartOf(none, person(() => 0), ZERO, 300)).toBeNull()
    expect(placeAt({ startedAt: ZERO, streams: { t: [0, 100], d: [0, 5], ll: [north(0), north(5)] } }, ZERO, 50)).toBeNull()
  })
  it('does not pretend to be more precise than GPS', () => {
    expect(apartText(12)).toBe('Bij elkaar')
    expect(apartText(67)).toBe('70 m uit elkaar')
  })
})
