import { classifyWay, type LatLon, type Way } from './routeplan'
import type { Line } from './tracks'

/**
 * Which paths around home were ever walked, and which are still new. A path counts as walked where a GPS line runs along
 * it: close by and in about the same direction, so crossing a path does not make it known. Pure functions (no DOM).
 */

/** Metres between a path and a GPS line that still counts as being on it: GPS under trees is easily 10 metres off. */
const NEAR = 22
/** Largest angle between a path and the line along it. */
const ALONG = Math.PI / 4
const CELL = 25
/** Metres between two looks at a path, and between two kept points of a GPS line. */
const LOOK = 12
/** A gap in the GPS shorter than this is filled; a match on a passing line shorter than MIN_KNOWN is ignored. */
const MAX_GAP = 40
const MIN_KNOWN = 25
/** A jump between two GPS points (signal lost, watch paused): nobody knows what lies between. */
const MAX_JUMP = 120
const LAT_METRES = 111_320

const at = <T>(list: ArrayLike<T>, index: number): T => list[index] as T

/** Everything ever walked around a centre, as points with a heading and the number of the first line that came there. */
export interface Walked {
  center: LatLon
  kx: number
  /** Per square of 25 metres: x, y, heading, line; four numbers per point. */
  cells: Map<number, number[]>
}

const cellKey = (row: number, column: number): number => (row + 5000) * 10_000 + column + 5000

/** The difference between two headings of a path, which has no direction. */
function turn(a: number, b: number): number {
  const d = Math.abs(a - b) % Math.PI
  return Math.min(d, Math.PI - d)
}

/** Collects the lines (oldest first) within `radius` metres of the centre. */
export function walkedGround(lines: Line[], center: LatLon, radius: number): Walked {
  const kx = LAT_METRES * Math.cos((center.lat * Math.PI) / 180)
  const cells = new Map<number, number[]>()
  const reach = radius + 2 * MAX_JUMP
  lines.forEach((line, number) => {
    for (let i = 1; i < line.lat.length; i++) {
      const ax = (at(line.lon, i - 1) - center.lon) * kx
      const ay = (at(line.lat, i - 1) - center.lat) * LAT_METRES
      if (Math.abs(ax) > reach || Math.abs(ay) > reach) continue
      const dx = (at(line.lon, i) - center.lon) * kx - ax
      const dy = (at(line.lat, i) - center.lat) * LAT_METRES - ay
      const length = Math.hypot(dx, dy)
      if (length < 1 || length > MAX_JUMP) continue
      const heading = Math.atan2(dy, dx)
      const steps = Math.ceil(length / LOOK)
      for (let s = 0; s < steps; s++) {
        const x = ax + (dx * (s + 0.5)) / steps
        const y = ay + (dy * (s + 0.5)) / steps
        const key = cellKey(Math.floor(y / CELL), Math.floor(x / CELL))
        const cell = cells.get(key)
        if (!cell) {
          cells.set(key, [x, y, heading, number])
          continue
        }
        // The hundredth time on the same spot adds nothing.
        let same = false
        for (let p = 0; p < cell.length && !same; p += 4) same = Math.abs(at(cell, p) - x) < 5 && Math.abs(at(cell, p + 1) - y) < 5 && turn(at(cell, p + 2), heading) < 0.3
        if (!same) cell.push(x, y, heading, number)
      }
    }
  })
  return { center, kx, cells }
}

/** The first line that went along here, or -1. */
function firstAlong(walked: Walked, x: number, y: number, heading: number): number {
  const row = Math.floor(y / CELL)
  const column = Math.floor(x / CELL)
  let first = -1
  for (let r = row - 1; r <= row + 1; r++) {
    for (let c = column - 1; c <= column + 1; c++) {
      const cell = walked.cells.get(cellKey(r, c))
      if (!cell) continue
      for (let p = 0; p < cell.length; p += 4) {
        const number = at(cell, p + 3)
        if (first >= 0 && number >= first) continue
        if (Math.hypot(at(cell, p) - x, at(cell, p + 1) - y) <= NEAR && turn(at(cell, p + 2), heading) <= ALONG) first = number
      }
    }
  }
  return first
}

interface Piece {
  /** Index of the segment of the way this piece is part of. */
  segment: number
  length: number
  from: LatLon
  to: LatLon
  /** Metres from the centre. */
  away: number
  /** The first line that came here; -1 = never walked. */
  by: number
}

/** Cuts a way in short pieces and tells for each who came there first, with GPS noise smoothed out. */
function piecesOf(walked: Walked, geometry: LatLon[]): Piece[] {
  const { center, kx } = walked
  const pieces: Piece[] = []
  for (let i = 1; i < geometry.length; i++) {
    const a = at(geometry, i - 1)
    const b = at(geometry, i)
    const ax = (a.lon - center.lon) * kx
    const ay = (a.lat - center.lat) * LAT_METRES
    const dx = (b.lon - a.lon) * kx
    const dy = (b.lat - a.lat) * LAT_METRES
    const length = Math.hypot(dx, dy)
    if (length === 0) continue
    const heading = Math.atan2(dy, dx)
    const steps = Math.ceil(length / LOOK)
    const point = (f: number): LatLon => ({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f })
    for (let s = 0; s < steps; s++) {
      const x = ax + (dx * (s + 0.5)) / steps
      const y = ay + (dy * (s + 0.5)) / steps
      pieces.push({ segment: i - 1, length: length / steps, from: s === 0 ? a : point(s / steps), to: s === steps - 1 ? b : point((s + 1) / steps), away: Math.hypot(x, y), by: firstAlong(walked, x, y, heading) })
    }
  }
  smooth(pieces, (piece) => piece.by < 0, MAX_GAP)
  smooth(pieces, (piece) => piece.by >= 0, MIN_KNOWN)
  return pieces
}

/** Gives runs of `odd` pieces shorter than `shortest`, with other pieces on both sides, the value of what lies around them. */
function smooth(pieces: Piece[], odd: (piece: Piece) => boolean, shortest: number): void {
  for (let i = 0; i < pieces.length; i++) {
    if (!odd(at(pieces, i))) continue
    let end = i
    let length = 0
    while (end < pieces.length && odd(at(pieces, end))) length += at(pieces, end++).length
    if (i > 0 && end < pieces.length && length < shortest) {
      const by = Math.max(at(pieces, i - 1).by, at(pieces, end).by)
      for (let k = i; k < end; k++) at(pieces, k).by = by
    }
    i = end
  }
}

const OPEN = new Set(['yes', 'permissive', 'designated', 'destination', 'public'])

/** Whether everybody may walk here. Stricter than the planner: a path that is new to you must not end at a gate or a range. */
export function isOpen(tags: Record<string, string>): boolean {
  if (!classifyWay(tags)) return false
  if (tags.foot) return OPEN.has(tags.foot)
  return !tags.access || OPEN.has(tags.access)
}

/** Whether a way counts as a path to discover: no main roads, driveways, car parks or pavements next to a street. */
export function isPath(tags: Record<string, string>): boolean {
  const info = classifyWay(tags)
  return info !== null && !info.busy && info.highway !== 'service' && !['sidewalk', 'crossing', 'traffic_island'].includes(tags.footway ?? '') && isOpen(tags)
}

/** Per segment of a way the share that is not new, 0 to 1. Roads that are no path to discover are never new. */
export function knownShares(walked: Walked, way: Way): number[] {
  const count = way.geometry.length - 1
  if (!isPath(way.tags)) return new Array<number>(count).fill(1)
  const known = new Array<number>(count).fill(0)
  const total = new Array<number>(count).fill(0)
  for (const piece of piecesOf(walked, way.geometry)) {
    total[piece.segment] = at(total, piece.segment) + piece.length
    if (piece.by >= 0) known[piece.segment] = at(known, piece.segment) + piece.length
  }
  return known.map((metres, i) => (at(total, i) > 0 ? metres / at(total, i) : 1))
}

/** A piece of path that was first walked on the same training (`by`), or never (-1). */
export interface Stretch {
  by: number
  metres: number
  points: LatLon[]
}

export interface Area {
  /** Metres of path within the circle. */
  total: number
  fresh: Stretch[]
  /** In the order in which they were discovered. */
  known: Stretch[]
}

/** All paths within `radius` metres of the centre, cut into what is new and what is known. */
export function exploreArea(ways: Way[], walked: Walked, radius: number): Area {
  const area: Area = { total: 0, fresh: [], known: [] }
  for (const way of ways) {
    if (!isPath(way.tags)) continue
    let current = null as Stretch | null
    for (const piece of piecesOf(walked, way.geometry)) {
      if (piece.away > radius) {
        current = null
        continue
      }
      area.total += piece.length
      if (current?.by !== piece.by) {
        current = { by: piece.by, metres: 0, points: [piece.from] }
        ;(piece.by < 0 ? area.fresh : area.known).push(current)
      }
      current.metres += piece.length
      current.points.push(piece.to)
    }
  }
  area.known.sort((a, b) => a.by - b.by)
  return area
}

/** Metres of new path per training, by its number. */
export function foundBy(area: Area): Map<number, number> {
  const found = new Map<number, number>()
  for (const { by, metres } of area.known) found.set(by, (found.get(by) ?? 0) + metres)
  return found
}
