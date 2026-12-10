import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Roads around a point from the server's shared cache (`/api/roads`); the server asks Overpass for missing tiles. */
const waySchema = z.object({
  id: z.number().optional(),
  tags: z.record(z.string(), z.string()),
  geometry: z.array(z.object({ lat: z.number(), lon: z.number() })),
})

const roadsSchema = z.object({ ways: z.array(waySchema), cachedAt: z.number().nullish() })

export type RoadsAnswer = z.infer<typeof roadsSchema>

export function fetchRoads(lat: number, lon: number, radius: number, client: ApiClient = api): Promise<RoadsAnswer> {
  const query = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), radius: String(Math.round(radius)) })
  return client.request(`/api/roads?${query.toString()}`, { schema: roadsSchema })
}
