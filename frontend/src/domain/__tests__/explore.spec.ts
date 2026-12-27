import { describe, expect, it } from 'vitest'

import { exploreArea, foundBy, isOpen, isPath, knownShares, walkedGround } from '../explore'
import { buildGraph, generateLoops, type LatLon, type Way } from '../routeplan'
import { decodeLine, encodeLine, type Line } from '../tracks'

const HOME = { lat: 52, lon: 6 }
const KX = 111_320 * Math.cos((HOME.lat * Math.PI) / 180)
/** A place in metres east and north of home. */
const pt = (x: number, y: number): LatLon => ({ lat: HOME.lat + y / 111_320, lon: HOME.lon + x / KX })
const way = (points: [number, number][], tags: Record<string, string> = { highway: 'path' }): Way => ({ tags, geometry: points.map(([x, y]) => pt(x, y)) })
/** A GPS line with a point every 15 metres, `off` metres beside the straight line. */
function line(from: [number, number], to: [number, number], off = 0): Line {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  const steps = Math.round(length / 15)
  const side = [(-(to[1] - from[1]) / length) * off, ((to[0] - from[0]) / length) * off] as const
  return decodeLine(encodeLine(Array.from({ length: steps + 1 }, (_, i) => {
    const p = pt(from[0] + ((to[0] - from[0]) * i) / steps + side[0], from[1] + ((to[1] - from[1]) * i) / steps + side[1])
    return [p.lat, p.lon] as [number, number]
  })))
}
const metres = (list: { metres: number }[]): number => list.reduce((sum, item) => sum + item.metres, 0)

describe('explore', () => {
  it('knows a path that a GPS line runs along, also a few metres beside it and the other way', () => {
    const road = way([[0, 0], [500, 0]])
    for (const walk of [line([0, 0], [500, 0], 12), line([500, 0], [0, 0], -12)]) {
      const area = exploreArea([road], walkedGround([walk], HOME, 1000), 1000)
      expect(area.total).toBeCloseTo(500, 0)
      expect(area.fresh).toEqual([])
      expect(metres(area.known)).toBeCloseTo(500, 0)
    }
  })

  it('does not know a path that was only crossed, or one further away', () => {
    const ground = walkedGround([line([0, 0], [500, 0])], HOME, 1000)
    const area = exploreArea([way([[250, -200], [250, 200]]), way([[0, 40], [500, 40]])], ground, 1000)
    expect(area.known).toEqual([])
    expect(metres(area.fresh)).toBeCloseTo(900, 0)
  })

  it('cuts a way where the walk left it and gives every part to the first training that came there', () => {
    const area = exploreArea([way([[0, 0], [600, 0]])], walkedGround([line([0, 0], [200, 0]), line([0, 0], [400, 0])], HOME, 1000), 1000)
    expect(area.known.map(({ by }) => by)).toEqual([0, 1])
    const found = foundBy(area)
    expect(found.get(0)).toBeGreaterThan(190)
    expect(found.get(0)).toBeLessThan(230)
    expect(found.get(1)).toBeGreaterThan(180)
    expect(metres(area.fresh)).toBeGreaterThan(170)
  })

  it('fills a short gap in the GPS, but not a jump', () => {
    const road = way([[0, 0], [600, 0]])
    const short = exploreArea([road], walkedGround([line([0, 0], [285, 0]), line([345, 0], [600, 0])], HOME, 1000), 1000)
    expect(short.fresh).toEqual([])
    const jump = decodeLine(encodeLine([pt(0, 0), pt(15, 0), pt(585, 0), pt(600, 0)].map((p) => [p.lat, p.lon])))
    expect(metres(exploreArea([road], walkedGround([jump], HOME, 1000), 1000).fresh)).toBeGreaterThan(500)
  })

  it('only counts what lies within the circle', () => {
    expect(exploreArea([way([[0, 0], [1000, 0]])], walkedGround([], HOME, 300), 300).total).toBeCloseTo(300, -2)
  })

  it('leaves out roads that are closed, and roads nobody goes to discover', () => {
    expect(isOpen({ highway: 'track' })).toBe(true)
    expect(isOpen({ highway: 'track', access: 'private', foot: 'yes' })).toBe(true)
    const closed: Record<string, string>[] = [{ access: 'private' }, { access: 'military' }, { access: 'permit' }, { access: 'customers' }, { foot: 'no' }, { foot: 'private' }]
    for (const tags of closed) expect(isOpen({ highway: 'track', ...tags })).toBe(false)
    expect(isPath({ highway: 'residential' })).toBe(true)
    const dull: Record<string, string>[] = [{ highway: 'primary' }, { highway: 'service' }, { highway: 'footway', footway: 'sidewalk' }, { highway: 'motorway' }]
    for (const tags of dull) expect(isPath(tags)).toBe(false)
  })

  it('makes loops that prefer new paths', async () => {
    // Streets 100 metres apart; everything south of home was walked.
    const ways: Way[] = []
    const walks: Line[] = []
    for (let k = -15; k <= 15; k++) {
      const steps = Array.from({ length: 31 }, (_, i) => (i - 15) * 100)
      ways.push(way(steps.map((x) => [x, k * 100])), way(steps.map((y) => [k * 100, y])))
      if (k <= 0) walks.push(line([-1500, k * 100], [1500, k * 100]))
      walks.push(line([k * 100, -1500], [k * 100, 0]))
    }
    const ground = walkedGround(walks, HOME, 3000)
    const prefs = { lit: 'off', forestPaths: true } as const
    expect(knownShares(ground, way([[0, -100], [100, -100], [100, 200]]))[0]).toBe(1)
    const { routes } = await generateLoops(buildGraph(ways, prefs, (item) => knownShares(ground, item)), HOME, 4, { seed: 2 })
    const best = routes[0]
    if (!best) throw new Error('no route')
    expect((best.stats.fresh ?? 0) / best.stats.distance).toBeGreaterThan(0.8)
    expect(best.news?.some((part) => part.fresh)).toBe(true)
    const plain = await generateLoops(buildGraph(ways, prefs), HOME, 4, { seed: 2 })
    expect(plain.routes[0]?.stats.fresh).toBeUndefined()
    expect(plain.routes[0]).not.toHaveProperty('news')
  })
})
