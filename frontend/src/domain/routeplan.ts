// Route planner: a loop of the wanted distance from a start point, with street lighting as the main criterion.
// Roads come from OpenStreetMap (Overpass); the browser computes the route itself, nothing runs on a routing
// service. Pure functions (no DOM) so the tests can run them.

export interface LatLon {
  lat: number
  lon: number
}

export interface Place extends LatLon {
  name?: string
}

export interface Way {
  id?: number
  tags: Record<string, string>
  geometry: LatLon[]
}

export type Lit = 'yes' | 'assumed' | 'dark'
export type LitPref = 'strict' | 'prefer' | 'off'

export interface RoutePrefs {
  km: number
  lit: LitPref
  forestPaths: boolean
  pavedOnly: boolean
  avoidBusy: boolean
}

export interface WayInfo {
  lit: Lit
  paved: boolean
  busy: boolean
  highway: string
}

export interface Edge {
  len: number
  cost: number
  lit: Lit
  paved: boolean
  busy: boolean
  /** Cars drive here, so a junction with it costs attention. */
  car: boolean
  key: number
  to: number
  /** Share of it that was walked before; only when looking for new paths. */
  known?: number
}

export interface Graph {
  count: number
  lat: number[]
  lon: number[]
  adj: Edge[][]
  comp: Int32Array
  compLen: number[]
  usableWays: number
  prefs: RoutePrefs
  /** Nodes on a path that is still new; only when looking for new paths. */
  fresh?: Uint8Array
}

export interface RouteStats {
  distance: number
  litYes: number
  litAssumed: number
  litDark: number
  unpaved: number
  busy: number
  overlap: number
  /** Metres never walked before; only when looking for new paths. */
  fresh?: number
}

export interface Segment {
  lit: Lit
  points: LatLon[]
}

export interface Route {
  stats: RouteStats
  score: number
  points: LatLon[]
  segments: Segment[]
  doubled: [LatLon, LatLon][]
  /** The route cut into new and known parts; only when looking for new paths. */
  news?: { fresh: boolean; points: LatLon[] }[]
}

export type RouteError = 'netwerk' | 'start' | 'geen'

export const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search'
const CACHE_DAYS = 7

export const HIGHWAYS = ['footway', 'path', 'pedestrian', 'cycleway', 'track', 'residential', 'living_street', 'service', 'unclassified', 'tertiary', 'secondary', 'primary', 'tertiary_link', 'secondary_link', 'primary_link', 'road']
// Streets without a lit tag that we assume are lit in the Netherlands.
const ASSUMED_LIT_ROADS = new Set(['residential', 'living_street', 'tertiary', 'secondary', 'primary', 'tertiary_link', 'secondary_link', 'primary_link'])
const CAR_ROADS = new Set([...ASSUMED_LIT_ROADS, 'unclassified', 'road'])
const BUSY_ROADS = new Set(['primary', 'secondary', 'primary_link', 'secondary_link'])
const LIT_YES = new Set(['yes', 'automatic', '24/7', 'sunset-sunrise'])
const PAVED = new Set(['asphalt', 'paved', 'concrete', 'paving_stones', 'sett', 'concrete:plates', 'concrete:lanes', 'metal', 'cobblestone', 'bricks', 'brick'])
const UNPAVED = new Set(['unpaved', 'gravel', 'fine_gravel', 'dirt', 'ground', 'sand', 'grass', 'mud', 'earth', 'compacted', 'woodchips', 'pebblestone', 'gravel;dirt'])

// lit: 'strict' = only lit or residential, 'prefer' = unlit allowed but costly, 'off' = does not matter.
// forestPaths: allow forest paths (highway=track/path), separate from lighting.
export const DEFAULT_PREFS: RoutePrefs = { km: 8, lit: 'strict', forestPaths: false, pavedOnly: false, avoidBusy: true }

const at = <T>(list: ArrayLike<T>, index: number): T => list[index] as T

// ---------- OSM data ----------

/** Overpass query for all usable roads within `radius` metres of the centre. */
export function overpassQuery(center: LatLon, radius: number): string {
  const filter = `^(${HIGHWAYS.join('|')})$`
  return `[out:json][timeout:40];way(around:${String(Math.round(radius))},${String(center.lat)},${String(center.lon)})["highway"~"${filter}"];out tags geom;`
}

interface OverpassElement {
  type?: string
  id?: number
  tags?: Record<string, string>
  geometry?: LatLon[]
}

/** Converts the Overpass answer to a list of `{ tags, geometry }`. */
export function parseOverpass(json: { elements?: OverpassElement[] } | null | undefined): Way[] {
  return (json?.elements ?? [])
    .filter((element) => element.type === 'way' && Array.isArray(element.geometry) && element.geometry.length >= 2)
    .map((element) => ({ ...(element.id === undefined ? {} : { id: element.id }), tags: element.tags ?? {}, geometry: (element.geometry ?? []).map((p) => ({ lat: p.lat, lon: p.lon })) }))
}

/** Judges an OSM way for walking. Null when you may not or cannot walk there. */
export function classifyWay(tags: Record<string, string>): WayInfo | null {
  const highway = tags.highway
  if (!highway || !HIGHWAYS.includes(highway) || tags.area === 'yes' || tags.foot === 'no') return null
  if ((tags.access === 'no' || tags.access === 'private') && !['yes', 'permissive', 'designated'].includes(tags.foot ?? '')) return null

  let lit: Lit
  if (LIT_YES.has(tags.lit ?? '')) lit = 'yes'
  else if (tags.lit === 'no' || tags.lit === 'disused') lit = 'dark'
  else if (tags.lit) lit = 'assumed' // limited, interval, ...
  else if (ASSUMED_LIT_ROADS.has(highway) || ['sidewalk', 'crossing'].includes(tags.footway ?? '')) lit = 'assumed'
  else lit = 'dark'

  let paved: boolean
  if (PAVED.has(tags.surface ?? '')) paved = true
  else if (UNPAVED.has(tags.surface ?? '')) paved = false
  else if (highway === 'track') paved = tags.tracktype === 'grade1'
  else paved = highway !== 'path'

  return { lit, paved, busy: BUSY_ROADS.has(highway), highway }
}

// ---------- graph ----------

const EARTH = 6371000
const rad = (deg: number): number => (deg * Math.PI) / 180

/** Distance in metres between two points (equirectangular, good enough at this scale). */
export function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const x = rad(lon2 - lon1) * Math.cos(rad((lat1 + lat2) / 2))
  const y = rad(lat2 - lat1)
  return Math.sqrt(x * x + y * y) * EARTH
}

/** Multiplier on the length: the more we like walking there, the lower. Infinity = forbidden. */
function edgeFactor(info: WayInfo, prefs: RoutePrefs): number {
  if (!prefs.forestPaths && (info.highway === 'track' || info.highway === 'path')) return Infinity
  let f = 1
  if (info.lit === 'dark') {
    if (prefs.lit === 'strict') return Infinity
    if (prefs.lit === 'prefer') f *= 6
  } else if (info.lit === 'assumed' && prefs.lit !== 'off') {
    f *= 1.1
  }
  if (!info.paved) {
    if (prefs.pavedOnly) return Infinity
    f *= 1.15
  }
  if (info.busy && prefs.avoidBusy) f *= 3
  if (['footway', 'path', 'pedestrian', 'cycleway'].includes(info.highway)) f *= 0.9
  return f
}

/** How much longer a walked path may seem when looking for new ones. */
const KNOWN_COST = 2

/**
 * Builds a graph with one node per OSM point; ways share nodes through equal coordinates. With `known` (the walked share per
 * segment of a way) the routes look for paths that are still new.
 */
export function buildGraph(ways: Way[], prefsIn: Partial<RoutePrefs> = {}, known?: (way: Way) => number[]): Graph {
  const prefs = { ...DEFAULT_PREFS, ...prefsIn }
  const ids = new Map<string, number>()
  const lat: number[] = []
  const lon: number[] = []
  const adj: Edge[][] = []
  const nodeOf = (p: LatLon): number => {
    const key = `${String(Math.round(p.lat * 1e7))},${String(Math.round(p.lon * 1e7))}`
    let id = ids.get(key)
    if (id === undefined) {
      id = lat.length
      ids.set(key, id)
      lat.push(p.lat)
      lon.push(p.lon)
      adj.push([])
    }
    return id
  }
  let usable = 0
  for (const way of ways) {
    const info = classifyWay(way.tags)
    if (!info) continue
    const factor = edgeFactor(info, prefs)
    if (!Number.isFinite(factor)) continue
    usable++
    const shares = known?.(way)
    let prev = nodeOf(at(way.geometry, 0))
    for (let i = 1; i < way.geometry.length; i++) {
      const next = nodeOf(at(way.geometry, i))
      if (next === prev) continue
      const len = distance(at(lat, prev), at(lon, prev), at(lat, next), at(lon, next))
      const key = prev < next ? prev * 4194304 + next : next * 4194304 + prev
      const share = shares ? { known: at(shares, i - 1) } : {}
      const edge = { ...share, len, cost: len * factor * (1 + KNOWN_COST * (share.known ?? 0)), lit: info.lit, paved: info.paved, busy: info.busy, car: CAR_ROADS.has(info.highway), key }
      at(adj, prev).push({ ...edge, to: next })
      at(adj, next).push({ ...edge, to: prev })
      prev = next
    }
  }
  // Connected parts: a start in a closed-off piece gives no route.
  const comp = new Int32Array(lat.length).fill(-1)
  const compLen: number[] = []
  for (let s = 0; s < lat.length; s++) {
    if (at(comp, s) >= 0) continue
    const id = compLen.length
    let total = 0
    const stack = [s]
    comp[s] = id
    while (stack.length) {
      const n = stack.pop() as number
      for (const e of at(adj, n)) {
        total += e.len
        if (at(comp, e.to) < 0) {
          comp[e.to] = id
          stack.push(e.to)
        }
      }
    }
    compLen.push(total / 2)
  }
  const fresh = known ? { fresh: Uint8Array.from(adj, (edges) => (edges.some((edge) => (edge.known ?? 1) < 0.5) ? 1 : 0)) } : {}
  return { count: lat.length, lat, lon, adj, comp, compLen, usableWays: usable, prefs, ...fresh }
}

// ---------- shortest path ----------

interface Heap {
  size: () => number
  push: (priority: number, value: number) => void
  pop: () => number
}

/** Small binary min-heap on priority. */
function makeHeap(): Heap {
  const pri: number[] = []
  const val: number[] = []
  return {
    size: () => pri.length,
    push(p, v) {
      let i = pri.length
      pri.push(p)
      val.push(v)
      while (i > 0) {
        const parent = (i - 1) >> 1
        if (at(pri, parent) <= p) break
        pri[i] = at(pri, parent)
        val[i] = at(val, parent)
        i = parent
      }
      pri[i] = p
      val[i] = v
    },
    pop() {
      const top = at(val, 0)
      const lastP = pri.pop() as number
      const lastV = val.pop() as number
      const n = pri.length
      if (n > 0) {
        let i = 0
        for (;;) {
          let c = 2 * i + 1
          if (c >= n) break
          if (c + 1 < n && at(pri, c + 1) < at(pri, c)) c++
          if (at(pri, c) >= lastP) break
          pri[i] = at(pri, c)
          val[i] = at(val, c)
          i = c
        }
        pri[i] = lastP
        val[i] = lastV
      }
      return top
    },
  }
}

interface Path {
  nodes: number[]
  edges: Edge[]
}

/** Shortest path (on cost) from `from` to `to`; parts in `used` cost 25× so we do not walk back and forth. */
export function shortestPath(graph: Graph, from: number, to: number, used?: Set<number>): Path | null {
  const dist = new Float64Array(graph.count).fill(Infinity)
  const prevNode = new Int32Array(graph.count).fill(-1)
  const prevEdge: Edge[] = new Array<Edge>(graph.count)
  const heap = makeHeap()
  dist[from] = 0
  heap.push(0, from)
  const done = new Uint8Array(graph.count)
  while (heap.size() > 0) {
    const n = heap.pop()
    if (at(done, n)) continue
    done[n] = 1
    if (n === to) break
    for (const e of at(graph.adj, n)) {
      if (at(done, e.to)) continue
      const d = at(dist, n) + (used?.has(e.key) ? e.cost * 25 : e.cost)
      if (d < at(dist, e.to)) {
        dist[e.to] = d
        prevNode[e.to] = n
        prevEdge[e.to] = e
        heap.push(d, e.to)
      }
    }
  }
  if (at(dist, to) === Infinity) return null
  const nodes = [to]
  const edges: Edge[] = []
  for (let n = to; n !== from; n = at(prevNode, n)) {
    edges.push(at(prevEdge, n))
    nodes.push(at(prevNode, n))
  }
  return { nodes: nodes.reverse(), edges: edges.reverse() }
}

// ---------- making routes ----------

/** Deterministic random generator, so "other routes" is a new seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Nearest node (in a part that is long enough, and in `only` if given) to a point. */
function nearestNode(graph: Graph, point: LatLon, minComponentLength: number, only?: Uint8Array): { node: number; distance: number } {
  let best = -1
  let bestDist = Infinity
  for (let i = 0; i < graph.count; i++) {
    if (at(graph.compLen, at(graph.comp, i)) < minComponentLength || only?.[i] === 0) continue
    const d = distance(point.lat, point.lon, at(graph.lat, i), at(graph.lon, i))
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return { node: best, distance: bestDist }
}

/** Distance in metres from a point to the nearest vertex of any walkable way, whatever the preferences; null without roads. */
export function nearestWayDistance(ways: Way[], point: LatLon): number | null {
  let best = Infinity
  for (const way of ways) {
    if (!classifyWay(way.tags)) continue
    for (const p of way.geometry) best = Math.min(best, distance(point.lat, point.lon, p.lat, p.lon))
  }
  return Number.isFinite(best) ? best : null
}

/** Point at `meters` from `from` in direction `bearing` (radians, 0 = north). */
export function pointAt(from: LatLon, bearing: number, meters: number): LatLon {
  return {
    lat: from.lat + ((meters * Math.cos(bearing)) / EARTH) * (180 / Math.PI),
    lon: from.lon + ((meters * Math.sin(bearing)) / (EARTH * Math.cos(rad(from.lat)))) * (180 / Math.PI),
  }
}

/** Numbers about a route: distance and share per lighting class. */
export function routeStats(edges: Pick<Edge, 'len' | 'lit' | 'paved' | 'busy' | 'key' | 'known'>[]): RouteStats {
  let total = 0
  const lit = { yes: 0, assumed: 0, dark: 0 }
  let unpaved = 0
  let busy = 0
  let overlap = 0
  let fresh: number | null = null
  const seen = new Set<number>()
  for (const e of edges) {
    total += e.len
    if (e.known !== undefined) fresh = (fresh ?? 0) + (seen.has(e.key) ? 0 : e.len * (1 - e.known))
    lit[e.lit] += e.len
    if (!e.paved) unpaved += e.len
    if (e.busy) busy += e.len
    if (seen.has(e.key)) overlap += e.len
    seen.add(e.key)
  }
  const share = (v: number): number => (total ? v / total : 0)
  return { distance: total, litYes: share(lit.yes), litAssumed: share(lit.assumed), litDark: share(lit.dark), unpaved: share(unpaved), busy: share(busy), overlap: share(overlap), ...(fresh === null ? {} : { fresh }) }
}

/** Highest share a route may walk a piece twice (back and forth, detours). */
export const MAX_OVERLAP = 0.02

export interface Shapes {
  f1: number
  f2: number
  turn: number
}
export interface Loop {
  nodes: number[]
  edges: Edge[]
  off: number
  rank: number
}

/** One candidate: start → point 1 → point 2 → start, adjusting the radius until the distance is within `tolerance`. */
export function tryLoop(graph: Graph, startNode: number, start: LatLon, targetM: number, theta: number, shapes: Shapes, minComponent: number, tolerance = 0.05, rounds = 4): Loop | null {
  let radius = targetM / 4
  let best: Loop | null = null
  for (let iter = 0; iter < rounds; iter++) {
    const p1 = nearestNode(graph, pointAt(start, theta, radius * shapes.f1), minComponent, graph.fresh).node
    const p2 = nearestNode(graph, pointAt(start, theta + shapes.turn, radius * shapes.f2), minComponent, graph.fresh).node
    if (p1 < 0 || p2 < 0 || p1 === startNode || p2 === startNode || p1 === p2) return best
    const used = new Set<number>()
    const edges: Edge[] = []
    const nodes: number[] = []
    let ok = true
    for (const [a, b] of [[startNode, p1], [p1, p2], [p2, startNode]] as [number, number][]) {
      const leg = shortestPath(graph, a, b, used)
      if (!leg) {
        ok = false
        break
      }
      for (const e of leg.edges) used.add(e.key)
      edges.push(...leg.edges)
      nodes.push(...(nodes.length ? leg.nodes.slice(1) : leg.nodes))
    }
    if (!ok) return best
    const length = edges.reduce((sum, e) => sum + e.len, 0)
    const off = Math.abs(length - targetM) / targetM
    const doubled = routeStats(edges).overlap
    const rank = off + doubled * 2
    if (!best || rank < best.rank) best = { nodes, edges, off, rank }
    if (off < tolerance && doubled <= MAX_OVERLAP) break
    radius *= Math.min(1.6, Math.max(0.6, targetM / length))
  }
  return best
}

/** Parts as a series of { lit, points } for the colours on the map. */
function segmentsOf(graph: Graph, nodes: number[], edges: Edge[]): Segment[] {
  const segments: Segment[] = []
  let current: Segment | null = null
  edges.forEach((e, i) => {
    const from = { lat: at(graph.lat, at(nodes, i)), lon: at(graph.lon, at(nodes, i)) }
    const to = { lat: at(graph.lat, at(nodes, i + 1)), lon: at(graph.lon, at(nodes, i + 1)) }
    if (!current || current.lit !== e.lit) {
      current = { lit: e.lit, points: [from] }
      segments.push(current)
    }
    current.points.push(to)
  })
  return segments
}

/** Parts the route walks a second time, as a series of [from, to] points. */
function doubledOf(graph: Graph, nodes: number[], edges: Edge[]): [LatLon, LatLon][] {
  const seen = new Set<number>()
  const doubled: [LatLon, LatLon][] = []
  edges.forEach((e, i) => {
    if (seen.has(e.key)) {
      doubled.push([
        { lat: at(graph.lat, at(nodes, i)), lon: at(graph.lon, at(nodes, i)) },
        { lat: at(graph.lat, at(nodes, i + 1)), lon: at(graph.lon, at(nodes, i + 1)) },
      ])
    }
    seen.add(e.key)
  })
  return doubled
}

/** The route as a series of new and known parts; undefined when nobody asked. */
function newsOf(graph: Graph, nodes: number[], edges: Edge[]): Route['news'] {
  if (!graph.fresh) return undefined
  const news: NonNullable<Route['news']> = []
  edges.forEach((edge, i) => {
    const fresh = (edge.known ?? 1) < 0.5
    let current = news[news.length - 1]
    if (current?.fresh !== fresh) {
      current = { fresh, points: [{ lat: at(graph.lat, at(nodes, i)), lon: at(graph.lon, at(nodes, i)) }] }
      news.push(current)
    }
    current.points.push({ lat: at(graph.lat, at(nodes, i + 1)), lon: at(graph.lon, at(nodes, i + 1)) })
  })
  return news
}

export interface Candidate {
  loop: Loop
  stats: RouteStats
  score: number
  keys: Set<number>
}

export interface LoopOptions {
  count?: number
  keep?: number
  seed?: number
  onProgress?: (fraction: number) => void
}

export interface LoopStart {
  node: number
  point: LatLon
  minComponent: number
}

/** The node to start from, or why there is none. */
export function findStart(graph: Graph, start: LatLon, targetM: number): LoopStart | RouteError {
  const minComponent = Math.min(targetM * 0.8, 3000)
  const hit = nearestNode(graph, start, minComponent)
  if (hit.node < 0) return 'netwerk'
  if (hit.distance > 600) return 'start'
  return { node: hit.node, point: { lat: at(graph.lat, hit.node), lon: at(graph.lon, hit.node) }, minComponent }
}

/**
 * How pleasant a loop is, whatever the training: lower is better. The distance is judged by the caller. When looking for new
 * paths those count most, and a forest path is no longer a disadvantage unless light was asked for.
 */
export function loopScore(stats: RouteStats, prefs?: RoutePrefs): number {
  if (stats.fresh === undefined) return stats.overlap * 3 + stats.litDark * 4 + stats.litAssumed * 0.3 + stats.busy + stats.unpaved * 0.3
  const known = stats.distance ? 1 - stats.fresh / stats.distance : 1
  return known * 4 + stats.overlap * 3 + stats.busy + (prefs?.lit === 'off' ? 0 : stats.litDark * 4 + stats.litAssumed * 0.3)
}

/** The best candidates that differ enough from each other. */
export function pickDistinct<T extends Candidate>(candidates: T[], keep: number): T[] {
  const picked: T[] = []
  for (const c of [...candidates].sort((a, b) => a.score - b.score)) {
    const similar = picked.some((p) => {
      let shared = 0
      for (const key of c.keys) if (p.keys.has(key)) shared++
      return shared / Math.min(c.keys.size, p.keys.size) > 0.6
    })
    if (!similar) picked.push(c)
    if (picked.length >= keep) break
  }
  return picked
}

export function toRoute(graph: Graph, c: Candidate): Route {
  const news = newsOf(graph, c.loop.nodes, c.loop.edges)
  return {
    ...(news ? { news } : {}),
    stats: c.stats,
    score: c.score,
    points: c.loop.nodes.map((n) => ({ lat: at(graph.lat, n), lon: at(graph.lon, n) })),
    segments: segmentsOf(graph, c.loop.nodes, c.loop.edges),
    doubled: doubledOf(graph, c.loop.nodes, c.loop.edges),
  }
}

/** Makes routes: `routes` sorted from best to worse. Async so the page can draw in between. */
export async function generateLoops(graph: Graph, start: LatLon, km: number, options: LoopOptions = {}): Promise<{ routes: Route[]; error: RouteError | null }> {
  const targetM = km * 1000
  const count = options.count ?? 12
  const keep = options.keep ?? 3
  const rng = mulberry32(options.seed ?? 1)
  const from = findStart(graph, start, targetM)
  if (typeof from === 'string') return { routes: [], error: from }

  const candidates: Candidate[] = []
  for (let k = 0; k < count; k++) {
    const theta = (k / count) * 2 * Math.PI + rng() * 0.4
    const turn = (rng() < 0.5 ? -1 : 1) * (1 + rng() * 0.5)
    const shapes = { f1: 0.9 + rng() * 0.3, f2: 0.9 + rng() * 0.3, turn }
    const loop = tryLoop(graph, from.node, from.point, targetM, theta, shapes, from.minComponent)
    if (loop && loop.off < 0.2) {
      const stats = routeStats(loop.edges)
      const score = loop.off * 4 + loopScore(stats, graph.prefs)
      if (stats.overlap <= MAX_OVERLAP) candidates.push({ loop, stats, score, keys: new Set(loop.edges.map((e) => e.key)) })
    }
    options.onProgress?.((k + 1) / count)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const routes = pickDistinct(candidates, keep).map((c) => toRoute(graph, c))
  return { routes, error: routes.length ? null : 'geen' }
}

// ---------- export and map ----------

export const xml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c)

/** GPX 1.1 with one track; loads in Garmin Connect, Strava, Komoot and most watch apps. */
export function toGpx(route: Pick<Route, 'points'>, name: string, waypoints: (LatLon & { name: string })[] = []): string {
  const wpts = waypoints.map((p) => `  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><name>${xml(p.name)}</name></wpt>\n`).join('')
  const pts = route.points.map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"></trkpt>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Workout tracker" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xml(name)}</name></metadata>
${wpts}  <trk>
    <name>${xml(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`
}

/** World pixel (Web Mercator, 256 px tiles) for a coordinate and zoom level. */
export function worldPx(lat: number, lon: number, z: number): { x: number; y: number } {
  const size = 256 * 2 ** z
  return { x: ((lon + 180) / 360) * size, y: ((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2) * size }
}

/** Inverse of worldPx: coordinate for a world pixel. */
function unWorldPx(x: number, y: number, z: number): LatLon {
  const size = 256 * 2 ** z
  const n = Math.PI - (2 * Math.PI * y) / size
  return { lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, lon: (x / size) * 360 - 180 }
}

export interface MapTile {
  url: string
  left: number
  top: number
}

export interface MapView {
  zoom: number
  fitZoom: number
  center: LatLon
  tiles: MapTile[]
  project: (p: LatLon) => { x: number; y: number }
}

export interface ViewState {
  zoom: number
  center?: LatLon
}

/** Tiles and projection to draw a route on an OSM background. */
export function mapView(points: LatLon[], width: number, height: number, view?: ViewState | null): MapView {
  const pad = 16
  const lats = points.map((p) => p.lat)
  const lons = points.map((p) => p.lon)
  const box = { n: Math.max(...lats), s: Math.min(...lats), w: Math.min(...lons), e: Math.max(...lons) }
  let zoom = 17
  for (; zoom > 3; zoom--) {
    const a = worldPx(box.n, box.w, zoom)
    const b = worldPx(box.s, box.e, zoom)
    if (b.x - a.x <= width - 2 * pad && b.y - a.y <= height - 2 * pad) break
  }
  const fitZoom = zoom
  let center: LatLon = { lat: (box.n + box.s) / 2, lon: (box.w + box.e) / 2 }
  if (view?.zoom) {
    zoom = Math.min(19, Math.max(3, view.zoom))
    center = view.center ?? center
  }
  const a = worldPx(box.n, box.w, zoom)
  const b = worldPx(box.s, box.e, zoom)
  const mid = view?.zoom && view.center ? worldPx(center.lat, center.lon, zoom) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const originX = mid.x - width / 2
  const originY = mid.y - height / 2
  const tiles: MapTile[] = []
  const max = 2 ** zoom
  for (let tx = Math.floor(originX / 256); tx <= Math.floor((originX + width) / 256); tx++) {
    for (let ty = Math.floor(originY / 256); ty <= Math.floor((originY + height) / 256); ty++) {
      if (ty < 0 || ty >= max) continue
      tiles.push({ url: `https://tile.openstreetmap.org/${String(zoom)}/${String(((tx % max) + max) % max)}/${String(ty)}.png`, left: tx * 256 - originX, top: ty * 256 - originY })
    }
  }
  const project = (p: LatLon): { x: number; y: number } => {
    const q = worldPx(p.lat, p.lon, zoom)
    return { x: q.x - originX, y: q.y - originY }
  }
  return { zoom, fitZoom, center: unWorldPx(mid.x, mid.y, zoom), tiles, project }
}

/** The corners of the square around a circle, to fit a map on it. */
export function circleBounds(center: LatLon, radius: number): LatLon[] {
  const dLat = radius / 111_320
  const dLon = radius / (111_320 * Math.max(0.01, Math.cos((center.lat * Math.PI) / 180)))
  return [
    { lat: center.lat + dLat, lon: center.lon - dLon },
    { lat: center.lat - dLat, lon: center.lon + dLon },
  ]
}

/** Moves the map centre `dx`/`dy` screen pixels (dragging). */
export function panCenter(center: LatLon, zoom: number, dx: number, dy: number): LatLon {
  const c = worldPx(center.lat, center.lon, zoom)
  return unWorldPx(c.x - dx, c.y - dy, zoom)
}

/** Map centre after zooming around screen point (fx, fy) in a frame of width × height; keeps that point fixed. */
export function zoomCenter(center: LatLon, zoom: number, newZoom: number, fx: number, fy: number, width: number, height: number): LatLon {
  const c = worldPx(center.lat, center.lon, zoom)
  const gx = c.x + (fx - width / 2)
  const gy = c.y + (fy - height / 2)
  const k = 2 ** (newZoom - zoom)
  return unWorldPx(gx * k - (fx - width / 2), gy * k - (fy - height / 2), newZoom)
}

// ---------- network ----------

/**
 * Fetches the roads around the start point straight from Overpass (tries several servers) and keeps the answer
 * for a week in the browser's Cache API. This is the offline fallback behind the server-side cache (`api/roads.ts`).
 */
export async function fetchAreaDirect(center: LatLon, radius: number, fetchImpl: typeof fetch = fetch): Promise<Way[]> {
  const key = `route-${center.lat.toFixed(3)}-${center.lon.toFixed(3)}-${String(Math.round(radius / 500))}`
  const cacheUrl = `https://hardlopen.invalid/${key}`
  const cache = typeof caches === 'undefined' ? null : await caches.open('hardlopen-route').catch(() => null)
  if (cache) {
    const hit = await cache.match(cacheUrl).catch(() => undefined)
    if (hit && Date.now() - Number(hit.headers.get('x-saved') ?? 0) < CACHE_DAYS * 86400000) return parseOverpass((await hit.json()) as { elements?: OverpassElement[] })
  }
  let lastError: unknown = new Error('Overpass niet bereikbaar')
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(overpassQuery(center, radius))}`,
        signal: AbortSignal.timeout(45000),
      })
      if (!res.ok) throw new Error(`Overpass ${String(res.status)}`)
      const text = await res.text()
      const json = JSON.parse(text) as { elements?: OverpassElement[] }
      if (cache) await cache.put(cacheUrl, new Response(text, { headers: { 'x-saved': String(Date.now()), 'Content-Type': 'application/json' } })).catch(() => undefined)
      return parseOverpass(json)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

/** Search an address or place (OpenStreetMap Nominatim). */
export async function geocode(query: string, fetchImpl: typeof fetch = fetch): Promise<Place | null> {
  const q = new URLSearchParams({ q: query, format: 'json', limit: '1', countrycodes: 'nl,be,de', 'accept-language': 'nl' })
  const res = await fetchImpl(`${NOMINATIM_URL}?${q.toString()}`, { credentials: 'omit', referrerPolicy: 'origin' })
  if (!res.ok) throw new Error('Zoeken mislukt')
  const hit = ((await res.json()) as { display_name: string; lat: string; lon: string }[])[0]
  if (!hit) return null
  return { name: hit.display_name.split(',').slice(0, 3).join(',').trim(), lat: Number(hit.lat), lon: Number(hit.lon) }
}
