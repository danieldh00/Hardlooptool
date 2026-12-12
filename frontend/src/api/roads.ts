import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Roads around a point from the server's shared cache (`/api/roads`); the server asks Overpass for missing tiles. */
const waySchema = z.object({
  id: z.number().optional(),
  tags: z.record(z.string(), z.string()),
  geometry: z.array(z.object({ lat: z.number(), lon: z.number() })),
})

const roadsSchema = z.object({ ways: z.array(waySchema), cachedAt: z.number().nullish(), pending: z.number().optional() })

export type RoadsAnswer = z.infer<typeof roadsSchema>

export function fetchRoads(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<RoadsAnswer> {
  const query = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), radius: String(Math.round(radius)) })
  return client.request(`/api/roads?${query.toString()}`, { schema: roadsSchema })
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

const warmSchema = z.object({ total: z.number(), missing: z.number(), fetched: z.number() })

export type WarmAnswer = z.infer<typeof warmSchema>

/** One preload round: the server fills as many road tiles of the circle as its time budget allows. */
export function warmRoads(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<WarmAnswer> {
  return client.request('/api/roads/warm', {
    method: 'POST',
    body: { lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), radius: Math.round(radius) },
    schema: warmSchema,
  })
}

/**
 * Preloads the whole circle, round after round, until nothing is missing. `onProgress(done, total)` after each round; gives up
 * after 3 rounds without progress. `shouldStop` lets the user cancel.
 */
export async function warmArea(
  lat: number,
  lon: number,
  radius: number,
  onProgress: (done: number, total: number) => void,
  shouldStop: () => boolean = () => false,
  client: ApiClient = api,
): Promise<WarmAnswer> {
  let stalled = 0
  for (;;) {
    const answer = await warmRoads(lat, lon, radius, client)
    onProgress(answer.total - answer.missing, answer.total)
    if (answer.missing === 0 || shouldStop()) return answer
    stalled = answer.fetched === 0 ? stalled + 1 : 0
    if (stalled >= 3) throw new Error('Gebied laden stokt')
  }
}
