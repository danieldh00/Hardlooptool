import { distanceAt, type Streams } from './analysis'
import { hrZones, paceAt } from './zones'

/** How hard a training was, from its per-second data: time per heart-rate and pace zone, pace without the hills, and splits. */

/** A gap between two samples longer than this is a pause, not training time. */
const MAX_GAP = 15
/** Metres over which the slope is measured: shorter follows the noise of the altimeter. */
const SLOPE_SPAN = 100
const FLAT_COST = 3.6

/** Energy per metre on a slope against flat ground (Minetti et al. 2002): 1 = flat, above 1 = harder. */
export function slopeCost(slope: number): number {
  const i = Math.max(-0.3, Math.min(0.3, slope))
  return (155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + FLAT_COST) / FLAT_COST
}

/** Distance per sample as if the ground were flat; the real distance when there is no usable altitude. */
export function flatDistance(s: Streams): number[] {
  const { d, alt } = s
  if (!alt || alt.filter((value) => value !== null).length < alt.length / 2) return d
  const height: number[] = []
  let last = alt.find((value) => value !== null) ?? 0
  for (const value of alt) {
    last = value ?? last
    height.push(last)
  }
  const out = [d[0] ?? 0]
  let from = 0
  let to = 0
  for (let i = 1; i < d.length; i++) {
    const here = d[i] ?? 0
    while (from < i && here - (d[from] ?? 0) > SLOPE_SPAN / 2) from++
    while (to < d.length - 1 && (d[to] ?? 0) - here < SLOPE_SPAN / 2) to++
    const span = (d[to] ?? 0) - (d[from] ?? 0)
    const slope = span >= SLOPE_SPAN / 2 ? ((height[to] ?? 0) - (height[from] ?? 0)) / span : 0
    out.push((out[i - 1] ?? 0) + (here - (d[i - 1] ?? 0)) * slopeCost(slope))
  }
  return out
}

export interface ZoneTime {
  label: string
  /** Lower and upper edge as shown; null = open. */
  low: number | null
  high: number | null
  seconds: number
}

/** Upper edges (bpm) of zones 1 to 4: the user's own, else from maximum and resting heart rate. */
export function hrEdges(profile: { hrZones?: number[] | null; maxHr?: number | null; restHr?: number | null }): number[] | null {
  if (profile.hrZones?.length === 4) return profile.hrZones
  const zones = hrZones(profile.maxHr, profile.restHr)
  return zones ? zones.slice(0, 4).map((zone) => zone.bpm[1]) : null
}

export const HR_ZONE_NAMES = ['Herstel', 'Rustig', 'Tempo', 'Drempel', 'Maximaal'] as const

function perSample(s: Streams, add: (index: number, seconds: number) => void): void {
  for (let i = 1; i < s.t.length; i++) {
    const seconds = (s.t[i] ?? 0) - (s.t[i - 1] ?? 0)
    if (seconds > 0 && seconds <= MAX_GAP) add(i, seconds)
  }
}

export function timeInHrZones(s: Streams, edges: number[]): ZoneTime[] | null {
  const seconds = [0, 0, 0, 0, 0]
  perSample(s, (i, dt) => {
    const hr = s.hr?.[i]
    if (!hr) return
    const above = edges.findIndex((edge) => hr <= edge)
    const zone = above < 0 ? 4 : above
    seconds[zone] = (seconds[zone] ?? 0) + dt
  })
  if (seconds.every((value) => value === 0)) return null
  return seconds.map((value, zone) => ({
    label: HR_ZONE_NAMES[zone] ?? '',
    low: zone === 0 ? null : (edges[zone - 1] ?? 0) + 1,
    high: edges[zone] ?? null,
    seconds: value,
  }))
}

/** Halfway between the training paces of Daniels, as a share of VDOT. */
const PACE_EDGES: [string, number][] = [['Rustig', 0.73], ['Marathontempo', 0.84], ['Drempel', 0.925], ['Interval', 1.02]]

/** Time per pace zone, on the pace without the hills. `low` and `high` are the slow and the fast edge in s/km. */
export function timeInPaceZones(s: Streams, vdot: number): ZoneTime[] | null {
  const edges = PACE_EDGES.map(([, share]) => paceAt(vdot, share))
  const seconds = [0, 0, 0, 0, 0]
  const flat: Streams = { t: s.t, d: flatDistance(s) }
  perSample(s, (i, dt) => {
    const at = s.t[i] ?? 0
    const meters = distanceAt(flat, at + 10) - distanceAt(flat, at - 10)
    const span = Math.min(s.t[s.t.length - 1] ?? 0, at + 10) - Math.max(s.t[0] ?? 0, at - 10)
    const pace = meters > 0 ? (span / meters) * 1000 : Infinity
    // Standing still at a crossing is no running pace.
    if (pace > 1200) return
    const above = edges.findIndex((edge) => pace > edge)
    const zone = above < 0 ? 4 : above
    seconds[zone] = (seconds[zone] ?? 0) + dt
  })
  if (seconds.every((value) => value === 0)) return null
  const names = [...PACE_EDGES.map(([name]) => name), 'Snelheid']
  return seconds.map((value, zone) => ({
    label: names[zone] ?? '',
    low: zone === 0 ? null : Math.round(edges[zone - 1] ?? 0),
    high: zone === 4 ? null : Math.round(edges[zone] ?? 0),
    seconds: value,
  }))
}

export interface Split {
  /** Metres from the start to the end of this split. */
  until: number
  meters: number
  seconds: number
  /** s/km, and the same without the hills. */
  pace: number
  flatPace: number
  /** Metres up (or down) from the start to the end of the split. */
  climb: number | null
  hr: number | null
}

/** Seconds that really passed in training between two samples: pauses do not count. */
function movingClock(s: Streams): number[] {
  const out = [0]
  for (let i = 1; i < s.t.length; i++) {
    const dt = (s.t[i] ?? 0) - (s.t[i - 1] ?? 0)
    out.push((out[i - 1] ?? 0) + (dt > 0 && dt <= MAX_GAP ? dt : 0))
  }
  return out
}

/** The training per kilometre (or `every` metres); a last piece shorter than a tenth is left out. */
export function splits(s: Streams, every = 1000): Split[] {
  const total = s.d[s.d.length - 1] ?? 0
  if (s.d.length < 2 || total < every) return []
  const clock = movingClock(s)
  const flat = flatDistance(s)
  const out: Split[] = []
  let begin = 0
  // Value of a series at an exact distance, between two samples.
  const exact = (values: number[], index: number, meters: number): number => {
    const d0 = s.d[index - 1] ?? 0
    const span = (s.d[index] ?? 0) - d0
    const v0 = values[index - 1] ?? 0
    return span > 0 ? v0 + (((values[index] ?? 0) - v0) * (meters - d0)) / span : v0
  }
  let lastTime = 0
  let lastFlat = flat[0] ?? 0
  let lastMeters = s.d[0] ?? 0
  for (let i = 1; i < s.d.length; i++) {
    const final = i === s.d.length - 1
    while ((s.d[i] ?? 0) >= lastMeters + every || (final && (s.d[i] ?? 0) - lastMeters > every / 10)) {
      const until = Math.min(lastMeters + every, s.d[i] ?? 0)
      const time = exact(clock, i, until)
      const even = exact(flat, i, until)
      const meters = until - lastMeters
      const seconds = time - lastTime
      const beats = (s.hr ?? []).slice(begin, i + 1).filter((value): value is number => value !== null)
      const heights = (s.alt ?? []).slice(begin, i + 1).filter((value): value is number => value !== null)
      if (seconds > 0) {
        out.push({
          until,
          meters,
          seconds,
          pace: (seconds / meters) * 1000,
          flatPace: even > lastFlat ? (seconds / (even - lastFlat)) * 1000 : (seconds / meters) * 1000,
          climb: heights.length > 1 ? Math.round((heights[heights.length - 1] ?? 0) - (heights[0] ?? 0)) : null,
          hr: beats.length ? Math.round(beats.reduce((a, b) => a + b, 0) / beats.length) : null,
        })
      }
      lastTime = time
      lastFlat = even
      lastMeters = until
      begin = i
      if (until >= (s.d[i] ?? 0)) break
    }
  }
  return out
}

/** Average pace (s/km) as if the whole training were flat, or null without altitude or with hardly any hills. */
export function flatPace(s: Streams): number | null {
  if (!s.alt) return null
  const clock = movingClock(s)
  const seconds = clock[clock.length - 1] ?? 0
  const flat = flatDistance(s)
  const even = (flat[flat.length - 1] ?? 0) - (flat[0] ?? 0)
  const real = (s.d[s.d.length - 1] ?? 0) - (s.d[0] ?? 0)
  if (seconds <= 0 || even <= 0 || real <= 0) return null
  const pace = (seconds / even) * 1000
  return Math.abs((seconds / real) * 1000 - pace) >= 3 ? pace : null
}

/** Four rising edges between 60 and 230 bpm: the same rule as the server (ProfileCleaner). */
export function validEdges(edges: number[]): boolean {
  return edges.length === 4 && edges.every((edge, index) => Number.isInteger(edge) && edge >= 60 && edge <= 230 && edge > (edges[index - 1] ?? 0))
}
