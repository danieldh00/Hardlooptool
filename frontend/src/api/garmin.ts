import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Garmin link (`/api/garmin/*`): status of the personal API key. The key itself never comes back. */
export const garminStatusSchema = z.object({
  configured: z.boolean(),
  expiresOn: z.nullable(z.string()),
  daysLeft: z.nullable(z.number()),
})

export type GarminStatus = z.infer<typeof garminStatusSchema>

export function fetchGarminStatus(client: ApiClient = api): Promise<GarminStatus> {
  return client.request('/api/garmin/status', { schema: garminStatusSchema })
}

export function saveGarminKey(key: string, expiresOn: string | null, client: ApiClient = api): Promise<GarminStatus> {
  return client.request('/api/garmin/key', { method: 'POST', body: { key, expiresOn }, schema: garminStatusSchema })
}

export function removeGarminKey(client: ApiClient = api): Promise<GarminStatus> {
  return client.request('/api/garmin/key/remove', { method: 'POST', schema: garminStatusSchema })
}
