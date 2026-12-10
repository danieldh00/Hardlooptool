import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Strava link status (`/api/strava/status`): connection, shoes and the automatic-update webhook. */
const shoeSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  distance: z.number(),
  retired: z.boolean().optional(),
  primary: z.boolean().optional(),
})

export const stravaStatusSchema = z.object({
  source: z.string().nullable().optional(),
  clientId: z.string().nullable().optional(),
  connected: z.boolean(),
  athlete: z.string().nullable().optional(),
  lastSync: z.number().nullable().optional(),
  shoes: z.array(shoeSchema).default([]),
  webhook: z.boolean().optional(),
})

export type StravaStatus = z.infer<typeof stravaStatusSchema>
export type Shoe = z.infer<typeof shoeSchema>

export function fetchStravaStatus(client: ApiClient = api): Promise<StravaStatus> {
  return client.request('/api/strava/status', { schema: stravaStatusSchema })
}
