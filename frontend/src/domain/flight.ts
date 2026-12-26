import { pointAt, type Streams } from './analysis'

/** A training as a line to fly over: evenly spaced points on the map, and what was measured at every moment. */
export interface FlightLine {
  /** Web mercator position (0..1) and height in metres, at equal distances. */
  u: Float64Array
  v: Float64Array
  h: Float64Array
  count: number
}

const STEP = 8
const MAX_POINTS = 4000

export function flightLine(streams: Streams): FlightLine | null {
  const { d, ll, alt } = streams
  const start = d[0] ?? 0
  const total = (d[d.length - 1] ?? 0) - start
  if (!ll || ll.length !== d.length || total < 200) return null
  const count = Math.min(MAX_POINTS, Math.max(2, Math.round(total / STEP)))
  const u = new Float64Array(count)
  const v = new Float64Array(count)
  const h = new Float64Array(count)
  let i = 0
  let height = alt?.find((value) => value !== null) ?? 0
  for (let k = 0; k < count; k++) {
    const metres = start + (k / (count - 1)) * total
    while (i < d.length - 2 && (d[i + 1] ?? 0) < metres) i++
    const a = ll[i] ?? [0, 0]
    const b = ll[i + 1] ?? a
    const span = (d[i + 1] ?? 0) - (d[i] ?? 0)
    const f = span > 0 ? Math.min(1, Math.max(0, (metres - (d[i] ?? 0)) / span)) : 0
    const lat = ((a[0] + f * (b[0] - a[0])) * Math.PI) / 180
    u[k] = (a[1] + f * (b[1] - a[1]) + 180) / 360
    v[k] = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2
    height = alt?.[i] ?? height
    h[k] = height
  }
  return { u: smooth(u), v: smooth(v), h: smooth(h), count }
}

/** GPS jumps a few metres from side to side; from low above the ground that shows as a zigzag. */
function smooth(values: Float64Array): Float64Array {
  const weights = [1, 2, 3, 2, 1]
  return values.map((value, i) => {
    if (i < 2 || i > values.length - 3) return value
    return weights.reduce((sum, weight, k) => sum + weight * (values[i + k - 2] ?? value), 0) / 9
  })
}

/** How long the flight takes: about 45 seconds for 5 km, at most two and a half minutes for a long ride. */
export const flightSeconds = (km: number): number => Math.min(150, 25 + km * 4)

/** Standing still longer than this many seconds is skipped. */
const LONGEST_STOP = 15

/** The time of every sample without the long stops, so the flight does not wait at a café. */
export function flightClock({ t, d }: Streams): number[] {
  let clock = 0
  return t.map((seconds, i) => {
    if (i === 0) return 0
    const passed = seconds - (t[i - 1] ?? 0)
    const moving = (d[i] ?? 0) - (d[i - 1] ?? 0) > passed * 0.3
    clock += moving ? passed : Math.min(passed, LONGEST_STOP)
    return clock
  })
}

export interface FlightMoment {
  /** Position along the line, 0 to 1. */
  at: number
  /** Seconds since the start, stops included. */
  seconds: number
  metres: number
  /** Seconds per kilometre, heart rate and height; null when unknown. */
  pace: number | null
  hr: number | null
  height: number | null
}

/** Where the training was after a part (0 to 1) of its time: flying in time shows the fast and the slow stretches. */
export function momentAt(streams: Streams, clock: number[], part: number): FlightMoment {
  const { t, d, alt } = streams
  const last = clock.length - 1
  const goal = Math.min(1, Math.max(0, part)) * (clock[last] ?? 0)
  let low = 0
  let high = last
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if ((clock[middle] ?? 0) <= goal) low = middle
    else high = middle
  }
  const span = (clock[high] ?? 0) - (clock[low] ?? 0)
  const f = span > 0 ? Math.min(1, (goal - (clock[low] ?? 0)) / span) : 0
  const between = (values: number[]): number => (values[low] ?? 0) + f * ((values[high] ?? 0) - (values[low] ?? 0))
  const seconds = between(t)
  const from = d[0] ?? 0
  const total = (d[last] ?? 0) - from
  const metres = between(d) - from
  const point = pointAt(streams, seconds)
  return {
    at: total > 0 ? Math.min(1, Math.max(0, metres / total)) : 0,
    seconds: seconds - (t[0] ?? 0),
    metres,
    pace: point?.pace ?? null,
    hr: point?.hr ?? null,
    height: alt?.[f < 0.5 ? low : high] ?? null,
  }
}
