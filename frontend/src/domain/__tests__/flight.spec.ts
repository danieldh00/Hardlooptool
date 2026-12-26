import { describe, expect, it } from 'vitest'

import { flightClock, flightLine, flightSeconds, momentAt } from '../flight'

const straight = (count: number, step = 10) => ({
  t: Array.from({ length: count }, (_, i) => i * 4),
  d: Array.from({ length: count }, (_, i) => i * step),
  ll: Array.from({ length: count }, (_, i): [number, number] => [52 + i * 0.0001, 5]),
  alt: Array.from({ length: count }, (_, i) => i),
  hr: Array.from({ length: count }, () => 140),
})

describe('flightLine', () => {
  it('spaces the points evenly over the distance, on the mercator map', () => {
    const line = flightLine(straight(101))
    expect(line?.count).toBe(125)
    expect(line?.u[0]).toBeCloseTo(185 / 360, 10)
    // North is up, so v goes down.
    expect(line?.v[124]).toBeLessThan(line?.v[0] ?? 0)
    expect(line?.h[124]).toBeCloseTo(99, 0)
  })

  it('has nothing to draw without a track, or for a few metres', () => {
    expect(flightLine({ t: [0, 1], d: [0, 900] })).toBeNull()
    expect(flightLine(straight(5))).toBeNull()
  })

  it('does without heights', () => {
    expect(flightLine({ ...straight(101), alt: null })?.h[50]).toBe(0)
  })
})

describe('flight in time', () => {
  it('skips a long stop, but tells the real time', () => {
    const streams = { t: [0, 100, 1300, 1400], d: [0, 300, 300, 600] }
    const clock = flightClock(streams)
    expect(clock).toEqual([0, 100, 115, 215])
    expect(momentAt(streams, clock, 1)).toMatchObject({ at: 1, seconds: 1400, metres: 600, height: null })
    expect(momentAt(streams, clock, 100 / 215).metres).toBeCloseTo(300)
  })

  it('gives place, heart rate and height, and stays within the training', () => {
    const streams = straight(101)
    const clock = flightClock(streams)
    expect(momentAt(streams, clock, 0.5)).toMatchObject({ at: 0.5, metres: 500, seconds: 200, hr: 140, height: 50 })
    expect(momentAt(streams, clock, -1).at).toBe(0)
    expect(momentAt(streams, clock, 3).at).toBe(1)
  })

  it('takes longer for a longer training, up to a limit', () => {
    expect(flightSeconds(5)).toBe(45)
    expect(flightSeconds(120)).toBe(150)
  })
})
