import { describe, expect, it } from 'vitest'

import { decodeLine, encodeLine, groupRoutes, lengthOf, pointAlong, sameRoute, segmentTimes, shapeOf, thin, type Line } from '../tracks'

/** A line along [x, y] metres from a fixed place, every 15 m, at `speed` m/s. */
function lineOf(corners: [number, number][], speed = 3, shift = 0): Line {
  const points: [number, number][] = []
  corners.slice(1).forEach(([x, y], i) => {
    const [px, py] = corners[i] ?? [0, 0]
    const steps = Math.max(1, Math.round(Math.hypot(x - px, y - py) / 15))
    for (let s = 0; s < steps; s++) points.push([px + ((x - px) * s) / steps, py + ((y - py) * s) / steps])
  })
  points.push(corners[corners.length - 1] ?? [0, 0])
  const line = decodeLine(encodeLine(points.map(([x, y]) => [52.4 + (y + shift) / 111_320, 5.8 + (x + shift) / (111_320 * Math.cos((52.4 * Math.PI) / 180))])))
  line.d.forEach((d, i) => (line.t[i] = d / speed))
  return line
}
const SQUARE: [number, number][] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]]

describe('encoded lines', () => {
  it('reads what the server writes, also negative and large steps', () => {
    // 38.5, -120.2 at 0 s and 40.7, -120.95 at 0 s: the example of the polyline format with a time added.
    const line = decodeLine('_p~iF~ps|U?_ulLnnqC?')
    expect([...line.lat]).toEqual([38.5, 40.7])
    expect([...line.lon]).toEqual([-120.2, -120.95])
    expect(decodeLine('').lat).toHaveLength(0)
  })
  it('goes there and back', () => {
    const points: [number, number][] = [[52.40001, 5.8], [52.39, 5.81234], [-3.5, -179.99999]]
    const line = decodeLine(encodeLine(points))
    expect([...line.lat].map((lat, i) => [lat, line.lon[i]])).toEqual(points)
  })
  it('thins a recording and keeps both ends', () => {
    const points = Array.from({ length: 101 }, (_, i): [number, number] => [52 + i * 0.00001, 5])
    const thinned = thin(points, 0, 100)
    expect(thinned[0]).toEqual(points[0])
    expect(thinned[thinned.length - 1]).toEqual(points[100])
    expect(thinned.length).toBeLessThan(12)
  })
})

describe('the same route', () => {
  const home = shapeOf(lineOf(SQUARE))
  it('accepts GPS noise, the other direction and another starting point', () => {
    expect(sameRoute(home, shapeOf(lineOf(SQUARE, 4, 12)))).toBe(true)
    expect(sameRoute(home, shapeOf(lineOf([...SQUARE].reverse())))).toBe(true)
    expect(sameRoute(home, shapeOf(lineOf([[1000, 1000], [0, 1000], [0, 0], [1000, 0], [1000, 1000]])))).toBe(true)
  })
  it('refuses another route of the same length, a detour and a very short one', () => {
    expect(sameRoute(home, shapeOf(lineOf([[0, 0], [-1000, 0], [-1000, 1000], [0, 1000], [0, 0]])))).toBe(false)
    expect(sameRoute(home, shapeOf(lineOf([[0, 0], [1000, 0], [1000, 700], [1300, 700], [1300, 1000], [0, 1000], [0, 0]])))).toBe(false)
    expect(sameRoute(home, shapeOf(lineOf([[0, 0], [2000, 0]])))).toBe(false)
    const short = shapeOf(lineOf([[0, 0], [300, 0]]))
    expect(sameRoute(short, short)).toBe(false)
  })
  it('groups and leaves out what was done once', () => {
    const item = (name: string, line: Line) => ({ name, shape: shapeOf(line) })
    const groups = groupRoutes([item('a', lineOf(SQUARE)), item('b', lineOf([[0, 0], [4000, 0]])), item('c', lineOf(SQUARE, 3, 10))])
    expect(groups.map((group) => group.map((entry) => entry.name))).toEqual([['a', 'c']])
  })
})

describe('segments', () => {
  const segment = lineOf([[200, 0], [1000, 0], [1000, 400]])
  it('times the part of a training that follows the segment', () => {
    const [time, ...rest] = segmentTimes(segment, lineOf(SQUARE, 4, 8))
    expect(rest).toEqual([])
    expect(lengthOf(segment)).toBeCloseTo(1200, -1)
    expect(time?.seconds).toBeGreaterThan(290)
    expect(time?.seconds).toBeLessThan(310)
    expect(time?.from).toBeCloseTo(50, -1)
  })
  it('counts every lap', () => {
    expect(segmentTimes(segment, lineOf([...SQUARE, ...SQUARE.slice(1), ...SQUARE.slice(1)]))).toHaveLength(3)
  })
  it('does not count the other direction, a shortcut, a part or another place', () => {
    expect(segmentTimes(segment, lineOf([...SQUARE].reverse()))).toEqual([])
    expect(segmentTimes(segment, lineOf([[0, 0], [200, 0], [1000, 400], [1000, 2000]]))).toEqual([])
    expect(segmentTimes(segment, lineOf([[0, 0], [900, 0], [900, -900]]))).toEqual([])
    expect(segmentTimes(segment, lineOf(SQUARE, 3, 5000))).toEqual([])
    expect(segmentTimes(segment, lineOf([[0, 0], [30, 0]]))).toEqual([])
  })
  it('finds a place along the line', () => {
    const [lat, lon] = pointAlong(segment, 800)
    expect(lat).toBeCloseTo(52.4, 3)
    expect(lon).toBeCloseTo(5.8 + 1000 / (111_320 * Math.cos((52.4 * Math.PI) / 180)), 3)
    expect(pointAlong(segment, -5)[0]).toBeCloseTo(52.4, 4)
  })
})
