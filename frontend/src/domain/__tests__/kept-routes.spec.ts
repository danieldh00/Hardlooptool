import { describe, expect, it } from 'vitest'

import { tileKey, tilesAround } from '../kept-routes'
import { mapView } from '../routeplan'

/** A loop of about `km` kilometres. */
const loop = (km: number) => {
  const radius = km / (2 * Math.PI) / 111
  return Array.from({ length: 80 }, (_, i) => ({ lat: 52.4 + radius * Math.sin((i / 79) * 2 * Math.PI), lon: 5.8 + 1.64 * radius * Math.cos((i / 79) * 2 * Math.PI) }))
}

describe('tilesAround', () => {
  it('holds every picture of the first view on a phone, and of the route from close by', () => {
    const points = loop(8)
    const kept = new Set(tilesAround(points))
    expect(mapView(points, 340, 280).tiles.every((tile) => kept.has(tileKey(tile.url)))).toBe(true)
    for (const center of points) expect(mapView(points, 340, 280, { center, zoom: 16 }).tiles.every((tile) => kept.has(tileKey(tile.url)))).toBe(true)
  })

  it('has no gaps on a long straight stretch between two points', () => {
    const [a, b] = [{ lat: 52.4, lon: 5.8 }, { lat: 52.4, lon: 5.86 }]
    const kept = new Set(tilesAround([a, b]))
    expect(mapView([a, b], 340, 280, { center: { lat: 52.4, lon: 5.83 }, zoom: 16 }).tiles.every((tile) => kept.has(tileKey(tile.url)))).toBe(true)
  })

  it('stays within a size a phone can store, also for a long route', () => {
    for (const km of [3, 10, 30, 120]) {
      const tiles = tilesAround(loop(km))
      expect(tiles.length).toBeGreaterThan(20)
      expect(tiles.length).toBeLessThanOrEqual(700)
      expect(new Set(tiles).size).toBe(tiles.length)
    }
  })
})
