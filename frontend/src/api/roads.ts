import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Roads around a point from the server's shared cache (`/api/roads`); the server asks Overpass for missing tiles. */
const waySchema = z.object({
  id: z.optional(z.number()),
  tags: z.record(z.string(), z.string()),
  geometry: z.array(z.object({ lat: z.number(), lon: z.number() })),
})

const roadsSchema = z.object({ ways: z.array(waySchema), cachedAt: z.nullish(z.number()), pending: z.optional(z.number()) })

export type RoadsAnswer = z.infer<typeof roadsSchema>

export function fetchRoads(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<RoadsAnswer> {
  const query = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), radius: String(Math.round(radius)) })
  // A hung request must not leave the page busy for ever.
  return client.request(`/api/roads?${query.toString()}`, { schema: roadsSchema, signal: AbortSignal.timeout(75_000) })
}

/**
 * Roads for the area, asking again while the server is still filling its tile cache (`pending` > 0). Gives up when a round
 * makes no progress or after 12 rounds.
 */
export async function fetchRoadsComplete(
  lat: number,
  lon: number,
  radius: number,
  onProgress?: (pending: number) => void,
  client: ApiClient = api,
): Promise<RoadsAnswer> {
  let lastPending = Number.POSITIVE_INFINITY
  let stalled = 0
  for (let round = 0; round < 12; round++) {
    const answer = await fetchRoads(lat, lon, radius, client)
    if (!answer.pending) return answer
    onProgress?.(answer.pending)
    stalled = answer.pending >= lastPending ? stalled + 1 : 0
    if (stalled >= 2) break
    lastPending = answer.pending
  }
  throw new Error('Wegenkaart nog niet compleet')
}

const warmSchema = z.object({
  state: z.enum(['none', 'running', 'done', 'failed']),
  total: z.number(),
  missing: z.number(),
  radius: z.number(),
  error: z.nullish(z.string()),
  age: z.optional(z.number()),
  lat: z.nullish(z.number()),
  lon: z.nullish(z.number()),
})

export type WarmStatus = z.infer<typeof warmSchema>

/** Starts the background preload of a circle on the server (it keeps running when the app is closed). */
export function startWarm(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<WarmStatus> {
  return client.request('/api/roads/warm', {
    method: 'POST',
    body: { lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), radius: Math.round(radius) },
    schema: warmSchema,
  })
}

/** Progress of the background preload. */
export function warmStatus(client: ApiClient = api): Promise<WarmStatus> {
  return client.request('/api/roads/warm', { schema: warmSchema })
}

/** One preload round in this request, for when the server's queue does not pick the background job up. */
export function warmStep(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<WarmStatus> {
  return client.request('/api/roads/warm/step', {
    method: 'POST',
    body: { lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), radius: Math.round(radius) },
    schema: warmSchema,
  })
}

const coverageSchema = z.object({ tileLat: z.number(), tileLon: z.number(), tiles: z.array(z.tuple([z.number(), z.number()])) })

export type Coverage = z.infer<typeof coverageSchema>

/** Which tiles of the server's road cache are loaded around a point; loading a new area adds to these, never replaces them. */
export function fetchCoverage(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<Coverage> {
  const query = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), radius: String(Math.round(radius)) })
  return client.request(`/api/roads/coverage?${query.toString()}`, { schema: coverageSchema })
}

const diagnoseSchema = z.object({
  overpass: z.record(z.string(), z.string()),
  queue: z.object({ waiting: z.nullable(z.number()), oldestWaitingSeconds: z.nullable(z.number()), failed: z.array(z.string()) }),
  cache: z.string(),
})

export type Diagnose = z.infer<typeof diagnoseSchema>

/** What the server can do for the preload: internet from the app container, the queue and the cache. */
export function diagnoseRoads(client: ApiClient = api): Promise<Diagnose> {
  return client.request('/api/roads/diagnose', { schema: diagnoseSchema })
}

/** The diagnosis as short Dutch lines for the Route page. */
export function describeDiagnose(d: Diagnose): string {
  const lines = Object.entries(d.overpass).map(([host, result]) => `Server naar ${host}: ${result === 'ok' ? 'bereikbaar' : `niet bereikbaar (${result})`}`)
  const q = d.queue
  lines.push(q.waiting === null
    ? 'Wachtrij: niet te lezen'
    : `Wachtrij: ${String(q.waiting)} taken wachtend${q.oldestWaitingSeconds ? `, oudste al ${String(q.oldestWaitingSeconds)} s` : ''}`)
  for (const failure of q.failed) lines.push(`Laatste mislukte taak: ${failure}`)
  lines.push(`Cache: ${d.cache === 'ok' ? 'werkt' : d.cache}`)
  return lines.join('\n')
}
