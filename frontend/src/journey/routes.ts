import list from './routes.json'

/** The routes one can travel in a year. Lines © OpenStreetMap contributors (ODbL), collected via Waymarked Trails. */
export interface JourneyRoute {
  id: string
  name: string
  country: string
  km: number
  kind: string
  low: number
  high: number
  climb: number
  /** Position along the route (0..1) and name. */
  places: [number, string][]
  /** Longitude and latitude, for the line on the globe. */
  globe: [number, number][]
}

/** Points at equal distances along the route: mercator position (0..1) and height in metres. */
export interface JourneyLine {
  u: Float64Array
  v: Float64Array
  h: Float64Array
  count: number
}

export const ROUTES = list as unknown as JourneyRoute[]
export const DEFAULT_ROUTE = 'h2163573'

const files = import.meta.glob<string>('./routes/*.json', { query: '?url', import: 'default', eager: true })

export async function loadLine(id: string): Promise<JourneyLine> {
  const url = files[`./routes/${id}.json`]
  if (!url) throw new Error(`Unknown route ${id}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Route: ${response.status}`)
  const { line } = (await response.json()) as { line: [number, number, number][] }
  const out: JourneyLine = { u: new Float64Array(line.length), v: new Float64Array(line.length), h: new Float64Array(line.length), count: line.length }
  let x = 0
  let y = 0
  let z = 0
  line.forEach(([dx, dy, dz], i) => {
    out.u[i] = (x += dx) / 2 ** 22
    out.v[i] = (y += dy) / 2 ** 22
    out.h[i] = z += dz
  })
  return out
}

/** Value on the line at position f (0..1), linear between the points. */
export function along(values: Float64Array, f: number): number {
  const x = Math.min(1, Math.max(0, f)) * (values.length - 1)
  const i = Math.min(values.length - 2, Math.floor(x))
  const a = values[i] ?? 0
  return a + ((values[i + 1] ?? a) - a) * (x - i)
}
