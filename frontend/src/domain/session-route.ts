import { isLooseDuo } from './duo'
import { type Candidate, distance, type Edge, findStart, type Graph, type LatLon, type Loop, loopScore, MAX_OVERLAP, mulberry32, pickDistinct, type Route, type RouteError, routeStats, type Shapes, toRoute, tryLoop } from './routeplan'
import { sportOf } from './sport'
import { flatten, type FlatStep, type Kind, type Training } from './workout'
import { targetPace, vdotFromRace } from './zones'

// A loop for one precise training: every step gets its own stretch of road. The length comes from the steps, and of
// all loops that fit, the one wins whose fast parts have the fewest side streets, sharp bends and dark stretches.

export interface SessionLeg {
  kind: Kind
  label: string
  rep?: number
  reps?: number
  seconds: number
  meters: number
  /** The part that has to go well: here the road matters most. */
  hard: boolean
}

export interface PlacedLeg extends SessionLeg {
  /** Metres from the start of the route. */
  from: number
  to: number
  points: LatLon[]
  sideStreets: number
  busyCrossings: number
  bends: number
  /** Shares of the length, 0 to 1. */
  dark: number
  unpaved: number
}

export interface SessionRoute extends Route {
  legs: PlacedLeg[]
  /** Metres the loop is longer (or, negative, shorter) than the training. */
  spare: number
}

/** Without a race time: 35 minutes for 5 km, the same runner the built-in schemas are written for. */
const FALLBACK_VDOT = vdotFromRace(5000, 2100)
const WALK_PACE = 660
const RECOVERY_PACE = 525

/** Expected pace of a step in seconds per km; null when you stay in one place. */
function paceOf(step: FlatStep, vdot: number | null, walking: boolean): number | null {
  if (step.kind === 'rest' || step.kind === 'drill') return null
  if (walking) return step.kind === 'fast' ? 570 : 690
  const pace = (target: Parameters<typeof targetPace>[1]): number => targetPace(vdot ?? FALLBACK_VDOT, target)?.mid ?? 420
  if (step.target) return pace(step.target)
  if (step.kind === 'walk') return WALK_PACE
  if (step.kind === 'fast') return pace(step.duration <= 90 ? 'sp200' : step.duration <= 180 ? 'sp400' : step.duration <= 360 ? 'sp800' : 'threshold')
  if (step.kind === 'easy' && /dribbel|herstel/i.test(step.label)) return RECOVERY_PACE
  if (/wandel/i.test(step.label)) return WALK_PACE
  if (step.kind === 'run' && /tempo/i.test(step.label)) return pace('threshold')
  return pace('easy')
}

/** The steps of a training with the distance each one takes. A distance in the step (or "5 km" in its name) goes first. */
export function sessionLegs(training: Pick<Training, 'items' | 'sport'>, vdot: number | null): SessionLeg[] {
  const walking = sportOf(training) !== 'run'
  const steps = flatten(training)
  const isHard = (step: FlatStep): boolean => step.kind === 'fast' || (step.target !== undefined && step.target !== 'easy')
  const anyHard = steps.some(isHard)
  return steps.map((step) => {
    const pace = paceOf(step, vdot, walking)
    const named = /^(\d+(?:[.,]\d+)?) km\b/.exec(step.label)?.[1]
    const meters = pace === null ? 0 : (step.distance ?? (named ? Number(named.replace(',', '.')) * 1000 : (step.duration / pace) * 1000))
    return {
      kind: step.kind,
      label: step.label,
      seconds: step.duration,
      meters,
      hard: anyHard ? isHard(step) : step.kind === 'run',
      ...(step.rep === undefined ? {} : { rep: step.rep }),
      ...(step.reps === undefined ? {} : { reps: step.reps }),
    }
  })
}

export const sessionMeters = (legs: Pick<SessionLeg, 'meters'>[]): number => legs.reduce((sum, leg) => sum + leg.meters, 0)

/** A loop makes sense for running, walking and hiking, without exercises on the spot. */
export function canHaveRoute(training: Pick<Training, 'items' | 'sport' | 'fromPreset'> & { presetId?: string }, vdot: number | null): boolean {
  // A loose duo training turns around for both: laying its steps one after the other gives the wrong route. In a schema only
  // the fastest runner goes back, the other follows the route.
  if (isLooseDuo(training)) return false
  if (!['run', 'walk', 'hike'].includes(sportOf(training))) return false
  const legs = sessionLegs(training, vdot)
  const meters = sessionMeters(legs)
  return legs.every((leg) => leg.kind !== 'drill') && meters >= 1500 && meters <= 30_000
}

/** Changes as soon as the steps of the training change: a stored route then no longer fits. */
export const stepsKey = (training: Pick<Training, 'items'>): string => flatten(training).map((step) => `${step.kind}${String(step.distance ?? '')}/${String(step.duration)}${step.target ?? ''}`).join(' ')

// ---------- what a loop is like along the way ----------

interface Junction {
  at: number
  busy: boolean
}
interface Track {
  points: LatLon[]
  /** Metres from the start, per point. */
  cum: number[]
  edges: Edge[]
  junctions: Junction[]
  bends: number[]
}

const at = <T>(list: ArrayLike<T>, index: number): T => list[index] as T

/** Junctions and bends closer together than this are one for the runner. */
const SAME_PLACE = 25
const BEND_WINDOW = 20
const SHARP = (65 * Math.PI) / 180

/** Point at `meters` along the track; `hint` is a point index at or before it. */
function along(track: Pick<Track, 'points' | 'cum'>, meters: number, hint = 0): { point: LatLon; index: number } {
  const { points, cum } = track
  let i = hint
  while (i < cum.length - 2 && at(cum, i + 1) < meters) i++
  const a = at(points, i)
  const b = at(points, Math.min(i + 1, points.length - 1))
  const length = at(cum, Math.min(i + 1, cum.length - 1)) - at(cum, i)
  const share = length > 0 ? Math.min(1, Math.max(0, (meters - at(cum, i)) / length)) : 0
  return { point: { lat: a.lat + (b.lat - a.lat) * share, lon: a.lon + (b.lon - a.lon) * share }, index: i }
}

function sharpBends(track: Pick<Track, 'points' | 'cum'>): number[] {
  const length = at(track.cum, track.cum.length - 1)
  const spots: LatLon[] = []
  let hint = 0
  for (let m = 0; m <= length; m += BEND_WINDOW / 2) {
    const spot = along(track, m, hint)
    hint = spot.index
    spots.push(spot.point)
  }
  const heading = (a: LatLon, b: LatLon): number => Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat)
  const turns = spots.map((spot, i) => {
    const before = spots[i - 2]
    const after = spots[i + 2]
    if (!before || !after) return 0
    const turn = Math.abs(heading(spot, after) - heading(before, spot))
    return turn > Math.PI ? 2 * Math.PI - turn : turn
  })
  const bends: number[] = []
  turns.forEach((turn, i) => {
    if (turn < SHARP || turn < Math.max(...turns.slice(Math.max(0, i - 2), i + 3))) return
    const meters = (i * BEND_WINDOW) / 2
    const last = bends[bends.length - 1]
    if (last === undefined || meters - last >= SAME_PLACE) bends.push(meters)
  })
  return bends
}

function trackOf(graph: Graph, loop: Pick<Loop, 'nodes' | 'edges'>): Track {
  const points = loop.nodes.map((n) => ({ lat: at(graph.lat, n), lon: at(graph.lon, n) }))
  const cum = [0]
  for (const edge of loop.edges) cum.push(at(cum, cum.length - 1) + edge.len)
  const junctions: Junction[] = []
  for (let i = 1; i < loop.nodes.length - 1; i++) {
    const others = at(graph.adj, at(loop.nodes, i)).filter((edge) => edge.car && edge.to !== loop.nodes[i - 1] && edge.to !== loop.nodes[i + 1])
    if (others.length === 0) continue
    const busy = others.some((edge) => edge.busy)
    const last = junctions[junctions.length - 1]
    if (last && at(cum, i) - last.at < SAME_PLACE) last.busy ||= busy
    else junctions.push({ at: at(cum, i), busy })
  }
  return { points, cum, edges: loop.edges, junctions, bends: sharpBends({ points, cum }) }
}

/** Lays the steps along the track. The last moving step takes up the difference, so you always end at home. */
function placeLegs(track: Track, legs: SessionLeg[]): PlacedLeg[] {
  const end = at(track.cum, track.cum.length - 1)
  const lastMoving = legs.reduce((last, leg, i) => (leg.meters > 0 ? i : last), -1)
  let from = 0
  let hint = 0
  return legs.map((leg, i) => {
    const start = from
    const to = i >= lastMoving ? end : Math.min(end, start + leg.meters)
    from = to
    const first = along(track, start, hint)
    const last = along(track, to, first.index)
    hint = last.index
    const inside = (meters: number): boolean => meters > start && meters < to
    let dark = 0
    let unpaved = 0
    for (let e = first.index; e <= Math.min(last.index, track.edges.length - 1); e++) {
      const edge = at(track.edges, e)
      const part = Math.max(0, Math.min(to, at(track.cum, e + 1)) - Math.max(start, at(track.cum, e)))
      if (edge.lit === 'dark') dark += part
      if (!edge.paved) unpaved += part
    }
    const length = to - start
    const junctions = track.junctions.filter((junction) => inside(junction.at))
    return {
      ...leg,
      from: start,
      to,
      points: [first.point, ...track.points.slice(first.index + 1, last.index + 1), last.point],
      sideStreets: junctions.filter((junction) => !junction.busy).length,
      busyCrossings: junctions.filter((junction) => junction.busy).length,
      bends: track.bends.filter(inside).length,
      dark: length > 0 ? dark / length : 0,
      unpaved: length > 0 ? unpaved / length : 0,
    }
  })
}

/** How much the road gets in the way of the hard parts: 0 is a free run, about 1 is one side street or bend per 400 m. */
export function hindrance(legs: PlacedLeg[], darkMatters: boolean): number {
  const hard = legs.filter((leg) => leg.hard && leg.to > leg.from)
  if (hard.length === 0) return 0
  const total = hard.reduce((sum, leg) => {
    const stops = leg.sideStreets + leg.busyCrossings * 3 + leg.bends
    return sum + stops / Math.max(1, (leg.to - leg.from) / 400) + (darkMatters ? leg.dark * 3 : 0) + leg.unpaved * 0.5
  }, 0)
  return total / hard.length
}

// ---------- making routes ----------

interface Try extends Candidate {
  theta: number
  shapes: Shapes
  legs: PlacedLeg[]
  length: number
}

export interface SessionOptions {
  keep?: number
  seed?: number
  onProgress?: (fraction: number) => void
}

/** Difference between the loop and the training that is still acceptable, as a share of the training. */
const MAX_OFF = 0.1
/** A loop that is too short comes off the last step; at least this share of it must remain. */
const MIN_LAST = 0.4
const WIDE = 96
const REFINE_ROUNDS = 6
const REFINE_TOP = 5
/** The street you live in may be walked out and back in, up to this length. */
const MAX_HOME_STRETCH = 400

/** Without the stubs: a way in and straight back out, left over from the point the loop was drawn through. */
function withoutStubs(loop: Loop, target: number): Loop {
  const nodes = [at(loop.nodes, 0)]
  const edges: Edge[] = []
  loop.edges.forEach((edge, i) => {
    if (edges[edges.length - 1]?.key === edge.key) {
      edges.pop()
      nodes.pop()
    } else {
      edges.push(edge)
      nodes.push(at(loop.nodes, i + 1))
    }
  })
  const length = edges.reduce((sum, edge) => sum + edge.len, 0)
  return { ...loop, nodes, edges, off: Math.abs(length - target) / target }
}

/**
 * Share of the loop that runs right next to another part of it. The cycle paths on both sides of one road are different
 * ways on the map, but for the runner it is there and back.
 */
function besideItself(track: Pick<Track, 'points' | 'cum'>): number {
  const STEP = 40
  const length = at(track.cum, track.cum.length - 1)
  const spots: LatLon[] = []
  let hint = 0
  for (let m = 0; m <= length; m += STEP) {
    const spot = along(track, m, hint)
    hint = spot.index
    spots.push(spot.point)
  }
  // The start and the end come together at home; that is no fault.
  const first = Math.ceil(MAX_HOME_STRETCH / STEP)
  const last = spots.length - first
  let beside = 0
  for (let i = first; i < last; i++) {
    const a = at(spots, i)
    for (let j = first; j < last; j++) {
      const b = at(spots, j)
      if (Math.abs(i - j) * STEP > 200 && distance(a.lat, a.lon, b.lat, b.lon) < 35) {
        beside++
        break
      }
    }
  }
  return last > first ? beside / (last - first) : 0
}

/** Share walked twice, apart from the way out of and back into your own street. */
function overlapBeyondHome(loop: Loop): number {
  const { edges } = loop
  let home = 0
  let i = 0
  while (i < edges.length / 2 && at(edges, i).key === at(edges, edges.length - 1 - i).key && home + at(edges, i).len <= MAX_HOME_STRETCH) home += at(edges, i++).len
  return routeStats(edges.slice(i, edges.length - i)).overlap
}

/**
 * Loops for one training, best first. First a wide search in all directions, then small changes to the best ones. Each loop
 * is judged both ways round, because the fast parts then land on other roads.
 */
export async function generateForSession(graph: Graph, start: LatLon, legs: SessionLeg[], options: SessionOptions = {}): Promise<{ routes: SessionRoute[]; error: RouteError | null }> {
  const target = sessionMeters(legs)
  const from = findStart(graph, start, target)
  if (typeof from === 'string') return { routes: [], error: from }
  const rng = mulberry32(options.seed ?? 1)
  const lastMeters = legs.filter((leg) => leg.meters > 0).pop()?.meters ?? 0
  const darkMatters = graph.prefs.lit !== 'off'
  const found: Try[] = []
  const total = WIDE + REFINE_ROUNDS * REFINE_TOP
  let done = 0

  const attempt = async (theta: number, shapes: Shapes): Promise<void> => {
    const drawn = tryLoop(graph, from.node, from.point, target, theta, shapes, from.minComponent, 0.02, 6)
    const loop = drawn && withoutStubs(drawn, target)
    if (loop && loop.off <= MAX_OFF) {
      const stats = routeStats(loop.edges)
      if (stats.distance >= target - lastMeters * (1 - MIN_LAST) && overlapBeyondHome(loop) <= MAX_OVERLAP) {
        const keys = new Set(loop.edges.map((edge) => edge.key))
        const back = { ...loop, nodes: [...loop.nodes].reverse(), edges: [...loop.edges].reverse() }
        const beside = besideItself(trackOf(graph, loop))
        const best = [loop, back]
          .map((way) => {
            const placed = placeLegs(trackOf(graph, way), legs)
            return { loop: way, stats, keys, theta, shapes, legs: placed, length: stats.distance, score: loop.off * 8 + loopScore(stats, graph.prefs) + beside * 6 + hindrance(placed, darkMatters) }
          })
          .sort((a, b) => a.score - b.score)[0]
        if (best) found.push(best)
      }
    }
    options.onProgress?.(++done / total)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  for (let k = 0; k < WIDE; k++) {
    const turn = (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 1.6)
    await attempt((k / WIDE) * 2 * Math.PI + rng() * 0.25, { f1: 0.6 + rng() * 0.9, f2: 0.6 + rng() * 0.9, turn })
  }
  for (let round = 0; round < REFINE_ROUNDS; round++) {
    const best = pickDistinct(found, REFINE_TOP)
    const near = (size: number): number => (rng() - 0.5) * size
    for (const { theta, shapes } of best) await attempt(theta + near(0.3), { f1: shapes.f1 + near(0.3), f2: shapes.f2 + near(0.3), turn: shapes.turn + near(0.4) })
  }

  const routes = pickDistinct(found, options.keep ?? 3).map((item) => ({ ...toRoute(graph, item), legs: item.legs, spare: item.length - target }))
  return { routes, error: routes.length ? null : 'geen' }
}

// ---------- words ----------

const count = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`

/** What you meet on a stretch, in words. */
export function describeLeg(leg: PlacedLeg): string {
  const parts: string[] = []
  if (leg.busyCrossings) parts.push(count(leg.busyCrossings, 'drukke weg', 'drukke wegen'))
  if (leg.sideStreets) parts.push(count(leg.sideStreets, 'zijstraat', 'zijstraten'))
  if (leg.bends) parts.push(count(leg.bends, 'scherpe bocht', 'scherpe bochten'))
  if (leg.dark > 0.1) parts.push(leg.dark > 0.9 ? 'donker' : 'deels donker')
  if (leg.unpaved > 0.1) parts.push(leg.unpaved > 0.9 ? 'onverhard' : 'deels onverhard')
  return parts.length ? parts.join(', ') : 'vrije weg'
}
