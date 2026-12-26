import { describe, expect, it } from 'vitest'

import { buildGraph, type LatLon, toGpx, type Way } from '../routeplan'
import { canHaveRoute, describeLeg, generateForSession, hindrance, sessionLegs, sessionMeters, stepsKey } from '../session-route'
import { findPreset, type Training } from '../workout'

const pt = (i: number, j: number): LatLon => ({ lat: 52.37 + j * 0.0009, lon: 5.78 + i * 0.00147 })
const preset = (id: string): Training => {
  const found = findPreset(id)
  if (!found) throw new Error(id)
  return found
}

/** Streets every 100 m in the west; in the east one long quiet cycle path around the fields. */
function town(): Way[] {
  const ways: Way[] = []
  const street = { highway: 'residential', lit: 'yes' }
  for (let k = 0; k <= 12; k++) {
    ways.push({ tags: street, geometry: Array.from({ length: 13 }, (_, i) => pt(i, k)) })
    ways.push({ tags: street, geometry: Array.from({ length: 13 }, (_, j) => pt(k, j)) })
  }
  const cycle = { highway: 'cycleway', surface: 'asphalt', lit: 'yes' }
  ways.push({ tags: cycle, geometry: Array.from({ length: 9 }, (_, i) => pt(12 + i, 0)) })
  ways.push({ tags: cycle, geometry: Array.from({ length: 13 }, (_, j) => pt(20, j)) })
  ways.push({ tags: cycle, geometry: Array.from({ length: 9 }, (_, i) => pt(12 + i, 12)) })
  return ways
}

describe('sessionLegs', () => {
  it('uses the distance of a step, a distance in its name, or time and pace', () => {
    const legs = sessionLegs(preset('sp5k2-w2-t1'), null)
    expect(legs.filter((leg) => leg.hard)).toHaveLength(6)
    expect(legs.filter((leg) => leg.hard).every((leg) => leg.meters === 400)).toBe(true)
    // Ten minutes easy for somebody who runs 5 km in 35 minutes.
    expect(legs[0]?.meters).toBeGreaterThan(1000)
    expect(legs[0]?.meters).toBeLessThan(1400)
    expect(sessionLegs(preset('sp5k2-w8-t2'), null)[1]?.meters).toBe(5000)
  })

  it('makes a faster runner cover more ground', () => {
    const training = preset('tempo')
    expect(sessionMeters(sessionLegs(training, 55))).toBeGreaterThan(sessionMeters(sessionLegs(training, 35)) * 1.2)
  })

  it('offers no route for exercises on the spot, other sports or a tiny training', () => {
    expect(canHaveRoute(preset('tempo'), null)).toBe(true)
    expect(canHaveRoute(preset('loopscholing-abc'), null)).toBe(false)
    expect(canHaveRoute(preset('duo-terug-1'), null)).toBe(false)
    expect(canHaveRoute({ items: preset('tempo').items, fromPreset: 'duo-terug-1' }, null)).toBe(false)
    expect(canHaveRoute(preset('kracht-lopers'), null)).toBe(false)
    expect(canHaveRoute({ ...preset('tempo'), sport: 'ride' }, null)).toBe(false)
    expect(canHaveRoute({ items: [{ type: 'step', kind: 'run', duration: 60 }] }, null)).toBe(false)
  })

  it('notices changed steps, not a changed name', () => {
    const training = preset('tempo')
    const renamed: Training = { ...training, name: 'Anders' }
    expect(stepsKey(renamed)).toBe(stepsKey(training))
    expect(stepsKey({ items: training.items.slice(1) })).not.toBe(stepsKey(training))
  })
})

describe('generateForSession', () => {
  it('fits the training on the loop and puts the fast part on the quiet road', async () => {
    const training: Training = {
      name: 'Tempo',
      items: [
        { type: 'step', kind: 'warmup', duration: 600, distance: 1500 },
        { type: 'step', kind: 'fast', duration: 480, distance: 1600 },
        { type: 'step', kind: 'cooldown', duration: 600, distance: 1500 },
      ],
    }
    const legs = sessionLegs(training, null)
    const { routes, error } = await generateForSession(buildGraph(town()), pt(10, 6), legs, { seed: 1 })
    expect(error).toBeNull()
    const best = routes[0]
    if (!best) throw new Error('no route')
    expect(Math.abs(best.spare)).toBeLessThan(460)
    expect(best.legs[0]?.from).toBe(0)
    expect(best.legs[1]?.from).toBeCloseTo(1500, 5)
    expect(best.legs[1]?.to).toBeCloseTo(3100, 5)
    expect(best.legs[2]?.to).toBeCloseTo(best.stats.distance, 3)
    expect(best.legs[0]?.points.slice(-1)[0]).toEqual(best.legs[1]?.points[0])
    // In the streets this part would meet some sixteen side streets.
    expect(best.legs[1]?.sideStreets).toBeLessThanOrEqual(5)
    expect(hindrance(best.legs, true)).toBeLessThanOrEqual(hindrance(routes[routes.length - 1]?.legs ?? [], true) + 1)
  })

  it('gives the same routes for the same seed', async () => {
    const legs = sessionLegs(preset('c25k-w3-t1'), null)
    const graph = buildGraph(town())
    const [a, b] = [await generateForSession(graph, pt(10, 6), legs, { seed: 3 }), await generateForSession(graph, pt(10, 6), legs, { seed: 3 })]
    expect(a.routes.map((route) => route.stats)).toEqual(b.routes.map((route) => route.stats))
  })

  it('says why there is no route', async () => {
    const legs = sessionLegs(preset('tempo'), null)
    expect((await generateForSession(buildGraph([]), pt(1, 1), legs)).error).toBe('netwerk')
    expect((await generateForSession(buildGraph(town()), pt(90, 90), legs)).error).toBe('start')
  })
})

describe('words and GPX', () => {
  const leg = { kind: 'fast' as const, label: 'Snel', seconds: 60, meters: 200, hard: true, from: 0, to: 200, points: [], sideStreets: 0, busyCrossings: 0, bends: 0, dark: 0, unpaved: 0 }
  it('describes a stretch', () => {
    expect(describeLeg(leg)).toBe('vrije weg')
    expect(describeLeg({ ...leg, sideStreets: 2, bends: 1, dark: 0.5 })).toBe('2 zijstraten, 1 scherpe bocht, deels donker')
  })
  it('puts the starts of the steps in the file, before the track', () => {
    const gpx = toGpx({ points: [pt(0, 0), pt(1, 1)] }, 'Test', [{ ...pt(0, 0), name: '1 Snel & vlot' }])
    expect(gpx).toContain('<name>1 Snel &amp; vlot</name></wpt>')
    expect(gpx.indexOf('<wpt')).toBeLessThan(gpx.indexOf('<trk>'))
  })
})
