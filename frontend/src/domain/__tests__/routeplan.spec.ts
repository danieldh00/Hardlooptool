import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

import * as routeplan from '../routeplan'
import type { LatLon, Way } from '../routeplan'

/* eslint-disable @typescript-eslint/no-explicit-any */
const load = createRequire(import.meta.url)
const old: any = load('../../../../hardlopen/frontend/js/routeplan.js')

const LAT = 52.37
const LON = 5.78
const pt = (i: number, j: number): LatLon => ({ lat: LAT + j * 0.0009, lon: LON + i * 0.00147 })

function city(): Way[] {
  const ways: Way[] = []
  for (let k = 0; k <= 15; k++) {
    ways.push({ tags: { highway: 'residential' }, geometry: Array.from({ length: 16 }, (_, i) => pt(i, k)) })
    ways.push({ tags: { highway: k === 7 ? 'primary' : 'residential', ...(k === 3 ? { lit: 'yes' } : {}) }, geometry: Array.from({ length: 16 }, (_, j) => pt(k, j)) })
  }
  ways.push({ tags: { highway: 'path' }, geometry: [pt(0, 0), pt(-1, -1), pt(0, 1)] })
  return ways
}

describe('routeplan', () => {
  it('classifies ways like the legacy code', () => {
    const tags: Record<string, string>[] = [{ highway: 'path' }, { highway: 'path', lit: 'yes' }, { highway: 'residential' }, { highway: 'residential', lit: 'no' },
      { highway: 'footway', footway: 'sidewalk' }, { highway: 'track' }, { highway: 'cycleway', surface: 'asphalt' }, { highway: 'primary' },
      { highway: 'motorway' }, { highway: 'residential', access: 'private' }, { highway: 'cycleway', foot: 'no' }]
    for (const t of tags) expect(routeplan.classifyWay(t)).toEqual(old.classifyWay(t))
  })

  it('builds the same graph and path, distance and query', () => {
    const prefs = { lit: 'prefer', forestPaths: true, pavedOnly: false, avoidBusy: true } as const
    const graph = routeplan.buildGraph(city(), prefs)
    const legacy = old.buildGraph(city(), prefs)
    expect(graph.count).toBe(legacy.count)
    expect(graph.usableWays).toBe(legacy.usableWays)
    expect(routeplan.distance(LAT, LON, LAT + 0.01, LON)).toBe(old.distance(LAT, LON, LAT + 0.01, LON))
    expect(routeplan.overpassQuery({ lat: LAT, lon: LON }, 3000)).toBe(old.overpassQuery({ lat: LAT, lon: LON }, 3000))
    expect(routeplan.pointAt({ lat: LAT, lon: LON }, 1.2, 800)).toEqual(old.pointAt({ lat: LAT, lon: LON }, 1.2, 800))
  })

  it('generates identical loops for a seed, with a valid GPX', async () => {
    const prefs = { lit: 'prefer', forestPaths: false, pavedOnly: false, avoidBusy: true } as const
    const start = pt(8, 8)
    const mine = await routeplan.generateLoops(routeplan.buildGraph(city(), prefs), start, 3, { seed: 4 })
    const legacy = await old.generateLoops(old.buildGraph(city(), prefs), start, 3, { seed: 4 })
    expect(mine.error).toBe(legacy.error)
    expect(mine.routes.length).toBe(legacy.routes.length)
    expect(mine.routes.length).toBeGreaterThan(0)
    expect(mine.routes.map((r) => r.stats)).toEqual(legacy.routes.map((r: any) => r.stats))
    const first = mine.routes[0]
    if (!first) throw new Error('no route')
    expect(routeplan.toGpx(first, 'Rondje 3 km')).toBe(old.toGpx(legacy.routes[0], 'Rondje 3 km').replace('Hardlooptool', 'Workout tracker'))
  })

  it('measures the distance to the nearest road whatever the preferences', () => {
    const ways: Way[] = [{ tags: { highway: 'residential', lit: 'no' }, geometry: [pt(0, 0), pt(1, 0)] }, { tags: { highway: 'motorway' }, geometry: [pt(0, 5), pt(1, 5)] }]
    const d = routeplan.nearestWayDistance(ways, pt(0, 2))
    expect(d).toBeGreaterThan(150)
    expect(d).toBeLessThan(250)
    expect(routeplan.nearestWayDistance([], pt(0, 0))).toBeNull()
  })

  it('reports an error without roads', async () => {
    const result = await routeplan.generateLoops(routeplan.buildGraph([], {}), pt(1, 1), 5)
    expect(result.routes).toEqual([])
    expect(result.error).not.toBeNull()
  })

  it('computes the same map view, pan and zoom', () => {
    const points = [pt(0, 0), pt(5, 3), pt(2, 6)]
    const view = routeplan.mapView(points, 340, 280)
    const legacy = old.mapView(points, 340, 280)
    expect(view.zoom).toBe(legacy.zoom)
    expect(view.fitZoom).toBe(legacy.fitZoom)
    expect(view.tiles).toEqual(legacy.tiles)
    expect(view.project(points[1] as LatLon)).toEqual(legacy.project(points[1]))
    expect(routeplan.panCenter(view.center, view.zoom, 30, -20)).toEqual(old.panCenter(legacy.center, legacy.zoom, 30, -20))
    expect(routeplan.zoomCenter(view.center, view.zoom, view.zoom + 1, 100, 90, 340, 280)).toEqual(old.zoomCenter(legacy.center, legacy.zoom, (legacy.zoom as number) + 1, 100, 90, 340, 280))
    const zoomed = routeplan.mapView(points, 340, 280, { zoom: 16, center: view.center })
    expect(zoomed.zoom).toBe(16)
  })

  it('parses Overpass elements and geocodes via fetch', async () => {
    const json = { elements: [{ type: 'way', id: 3, tags: { highway: 'path' }, geometry: [{ lat: 1, lon: 2 }, { lat: 1, lon: 3 }] }, { type: 'node', id: 4 }] }
    expect(routeplan.parseOverpass(json)).toEqual(old.parseOverpass(json).map((w: object) => ({ ...w, id: 3 })))
    const fake = ((): Promise<Response> => Promise.resolve(new Response(JSON.stringify([{ display_name: 'A, B, C, D', lat: '52.1', lon: '5.2' }])))) as typeof fetch
    expect(await routeplan.geocode('x', fake)).toEqual({ name: 'A, B, C', lat: 52.1, lon: 5.2 })
    const none = ((): Promise<Response> => Promise.resolve(new Response('[]'))) as typeof fetch
    expect(await routeplan.geocode('x', none)).toBeNull()
  })
})

describe('circleBounds', () => {
  it('gives the corners of the square around a circle, wider in longitude at this latitude', () => {
    const [nw, se] = routeplan.circleBounds({ lat: 52, lon: 5 }, 10000)
    expect(nw?.lat).toBeCloseTo(52.0898, 3)
    expect(se?.lat).toBeCloseTo(51.9102, 3)
    expect((se?.lon ?? 0) - (nw?.lon ?? 0)).toBeGreaterThan(0.2)
    expect((nw?.lat ?? 0) - (se?.lat ?? 0)).toBeLessThan(0.2)
  })
})
