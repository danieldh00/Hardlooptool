import { pointAt, type Streams } from './analysis'
import { distance } from './routeplan'

/** How far two people who trained at the same time were from each other, from the routes of both. */

export interface Located {
  streams: Streams
  startedAt: number
}
/** Without a sample this close to the moment (seconds) the place is unknown. */
const MAX_AWAY = 15
const EVERY = 5
/** GPS is off by some ten metres for each of the two, so closer than this is simply together. */
export const TOGETHER = 20

export const hasRoute = ({ streams }: Pick<Located, 'streams'>): boolean => (streams.ll?.length ?? 0) > 1 && streams.ll?.length === streams.t.length

/** Where someone was at a moment on the shared clock (`zero` in epoch ms). */
export function placeAt({ streams, startedAt }: Located, zero: number, t: number): [number, number] | null {
  const at = t - (startedAt - zero) / 1000
  const point = pointAt(streams, at)
  return point && Math.abs(point.t - at) <= MAX_AWAY ? (streams.ll?.[point.index] ?? null) : null
}

export function metersApart(a: Located, b: Located, zero: number, t: number): number | null {
  const [here, there] = [placeAt(a, zero, t), placeAt(b, zero, t)]
  return here && there ? distance(here[0], here[1], there[0], there[1]) : null
}

/** Metres as they may be shown: the measurement is not more precise than this. */
export const apartText = (meters: number): string => (meters < TOGETHER ? 'Bij elkaar' : `${String(Math.round(meters / 10) * 10)} m uit elkaar`)

export interface Apart {
  furthest: { t: number; meters: number }
  /** Share of the time that both trained in which they were together. */
  together: number
}

export function apartOf(a: Located, b: Located, zero: number, end: number): Apart | null {
  const all: { t: number; meters: number }[] = []
  for (let t = 0; t <= end; t += EVERY) {
    const meters = metersApart(a, b, zero, t)
    if (meters !== null) all.push({ t, meters })
  }
  // The middle of three in a row: one jump of the GPS is not a distance.
  const calm = all.map((item, index) => ({ t: item.t, meters: [all[index - 1] ?? item, item, all[index + 1] ?? item].map((near) => near.meters).sort((x, y) => x - y)[1] ?? item.meters }))
  const [first] = calm
  if (!first) return null
  return {
    furthest: calm.reduce((most, item) => (item.meters > most.meters ? item : most), first),
    together: calm.filter((item) => item.meters < TOGETHER).length / calm.length,
  }
}
