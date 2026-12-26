import { distance } from './routeplan'

/**
 * GPS lines of many trainings at once: decoding, recognising the same route and timing a segment. The lines come thinned
 * from the server (`backend/app/Domains/Activities/TrackLine.php`), about 15 metres between points.
 */
export interface Line {
  lat: Float64Array
  lon: Float64Array
  /** Seconds since the start, and metres along the line. */
  t: Float64Array
  d: Float64Array
}

export function decodeLine(text: string): Line {
  const values: number[] = []
  let value = 0
  let factor = 1
  for (let i = 0; i < text.length; i++) {
    const part = text.charCodeAt(i) - 63
    // Multiplication instead of shifting: a number can take more than 32 bits.
    value += (part & 0x1f) * factor
    factor *= 32
    if (part < 0x20) {
      values.push(value % 2 === 1 ? -(value + 1) / 2 : value / 2)
      value = 0
      factor = 1
    }
  }
  const count = Math.floor(values.length / 3)
  const line: Line = { lat: new Float64Array(count), lon: new Float64Array(count), t: new Float64Array(count), d: new Float64Array(count) }
  let lat = 0
  let lon = 0
  let t = 0
  for (let i = 0; i < count; i++) {
    lat += values[i * 3] ?? 0
    lon += values[i * 3 + 1] ?? 0
    t += values[i * 3 + 2] ?? 0
    line.lat[i] = lat / 1e5
    line.lon[i] = lon / 1e5
    line.t[i] = t
    if (i > 0) line.d[i] = at(line.d, i - 1) + distance(at(line.lat, i - 1), at(line.lon, i - 1), at(line.lat, i), at(line.lon, i))
  }
  return line
}

/** The other way round, for a new segment; the times are left at zero. */
export function encodeLine(points: [number, number][]): string {
  const number = (value: number): string => {
    let rest = value < 0 ? -value * 2 - 1 : value * 2
    let out = ''
    while (rest >= 32) {
      out += String.fromCharCode((rest % 32) + 32 + 63)
      rest = Math.floor(rest / 32)
    }
    return out + String.fromCharCode(rest + 63)
  }
  let out = ''
  let previous = [0, 0]
  for (const [lat, lon] of points) {
    const now = [Math.round(lat * 1e5), Math.round(lon * 1e5)]
    out += number((now[0] ?? 0) - (previous[0] ?? 0)) + number((now[1] ?? 0) - (previous[1] ?? 0)) + number(0)
    previous = now
  }
  return out
}

const at = (list: Float64Array, index: number): number => list[index] ?? 0
export const lengthOf = (line: Line): number => at(line.d, line.d.length - 1)

/** Points of a part of a recording, about `step` metres apart, both ends included. */
export function thin(ll: [number, number][], from: number, to: number, step = 15): [number, number][] {
  const out: [number, number][] = []
  for (let i = from; i <= to; i++) {
    const point = ll[i]
    const last = out[out.length - 1]
    if (point && (!last || i === to || distance(last[0], last[1], point[0], point[1]) >= step)) out.push(point)
  }
  return out
}

// ---------- the same route ----------

const CELL = 35
/** Metres per degree of longitude in the Netherlands; elsewhere the cells are a little wider or narrower, which is fine. */
const LON_METRES = 68_500
const row = (lat: number): number => Math.floor((lat * 111_320) / CELL) + 400_000
const column = (lon: number): number => Math.floor((lon * LON_METRES) / CELL) + 400_000
const key = (r: number, c: number): number => r * 1_000_000 + c

export interface Shape {
  length: number
  cells: Set<number>
  /** The cells and the ones around them: close enough to count as the same way. */
  around: Set<number>
}

/** The ground a line covers, in squares of 35 metres. */
export function shapeOf(line: Line): Shape {
  const cells = new Set<number>()
  for (let i = 0; i < line.lat.length; i++) {
    const lat = at(line.lat, i)
    const lon = at(line.lon, i)
    const next = Math.min(i + 1, line.lat.length - 1)
    const steps = Math.max(1, Math.ceil((at(line.d, next) - at(line.d, i)) / (CELL / 2)))
    for (let s = 0; s < steps; s++) cells.add(key(row(lat + ((at(line.lat, next) - lat) * s) / steps), column(lon + ((at(line.lon, next) - lon) * s) / steps)))
  }
  const around = new Set<number>()
  for (const cell of cells) for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) around.add(cell + r * 1_000_000 + c)
  return { length: lengthOf(line), cells, around }
}

function covered(cells: Set<number>, around: Set<number>): boolean {
  // Stop as soon as too much lies outside: most pairs are nothing alike.
  let missing = cells.size * 0.08
  for (const cell of cells) if (!around.has(cell) && --missing < 0) return false
  return true
}

/** Whether two trainings followed the same route, in either direction and from any starting point. */
export function sameRoute(a: Shape, b: Shape): boolean {
  if (a.length < 500 || Math.abs(a.length - b.length) > 0.12 * Math.max(a.length, b.length)) return false
  return covered(a.cells, b.around) && covered(b.cells, a.around)
}

/** Puts trainings on the same route together; each group is compared by its first member. Only groups of two or more. */
export function groupRoutes<T extends { shape: Shape }>(items: T[]): T[][] {
  const groups: T[][] = []
  for (const item of items) {
    const group = groups.find(([first]) => first && sameRoute(first.shape, item.shape))
    if (group) group.push(item)
    else groups.push([item])
  }
  return groups.filter((group) => group.length > 1)
}

// ---------- segments ----------

const NEAR = 30
const OFF = 45

/** Where a line passes a point: per passage the closest spot, in metres and seconds along the line. */
function passages(line: Line, lat: number, lon: number): { d: number; t: number }[] {
  const out: { d: number; t: number }[] = []
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180)
  let best: { off: number; d: number; t: number } | null = null
  for (let i = 0; i + 1 < line.lat.length; i++) {
    const ax = (at(line.lon, i) - lon) * kx
    const ay = (at(line.lat, i) - lat) * 111_320
    const bx = (at(line.lon, i + 1) - lon) * kx
    const by = (at(line.lat, i + 1) - lat) * 111_320
    const size = (bx - ax) ** 2 + (by - ay) ** 2
    const f = size === 0 ? 0 : Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / size))
    const off = Math.hypot(ax + f * (bx - ax), ay + f * (by - ay))
    if (off <= NEAR) {
      if (!best || off < best.off) best = { off, d: at(line.d, i) + f * (at(line.d, i + 1) - at(line.d, i)), t: at(line.t, i) + f * (at(line.t, i + 1) - at(line.t, i)) }
    } else if (best) {
      out.push(best)
      best = null
    }
  }
  if (best) out.push(best)
  return out
}

/** Point at `metres` along the line. */
export function pointAlong(line: Line, metres: number): [number, number] {
  let low = 0
  let high = line.d.length - 1
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (at(line.d, mid) <= metres) low = mid
    else high = mid
  }
  const span = at(line.d, high) - at(line.d, low)
  const f = span > 0 ? Math.min(1, Math.max(0, (metres - at(line.d, low)) / span)) : 0
  return [at(line.lat, low) + f * (at(line.lat, high) - at(line.lat, low)), at(line.lon, low) + f * (at(line.lon, high) - at(line.lon, low))]
}

export interface SegmentTime {
  /** Seconds over the segment, and seconds since the start of the training where it began. */
  seconds: number
  from: number
}

/** Every time a training went over a segment from start to end, in order. */
export function segmentTimes(segment: Line, line: Line): SegmentTime[] {
  const last = segment.lat.length - 1
  const length = lengthOf(segment)
  if (last < 1 || line.lat.length < 2 || lengthOf(line) < length * 0.9) return []
  const starts = passages(line, at(segment.lat, 0), at(segment.lon, 0))
  if (starts.length === 0) return []
  const ends = passages(line, at(segment.lat, last), at(segment.lon, last))
  const out: SegmentTime[] = []
  let free = -Infinity
  for (const start of starts) {
    if (start.d < free) continue
    const end = ends.find((item) => item.d - start.d >= length * 0.88 && item.d - start.d <= length * 1.14 + 20)
    if (!end || end.t <= start.t) continue
    let along = true
    for (let i = 1; i < 24 && along; i++) {
      const [lat, lon] = pointAlong(segment, (length * i) / 24)
      const [lat2, lon2] = pointAlong(line, start.d + ((end.d - start.d) * i) / 24)
      along = distance(lat, lon, lat2, lon2) <= OFF + length * 0.01
    }
    if (!along) continue
    out.push({ seconds: end.t - start.t, from: start.t })
    free = end.d - NEAR
  }
  return out
}
