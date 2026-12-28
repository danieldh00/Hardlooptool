import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Strava link (`/api/strava/*`): status with shoes, API-app settings, sync, webhook and disconnect. */
const shoeSchema = z.object({
  id: z.optional(z.string()),
  name: z.string(),
  distance: z.number(),
  retired: z.optional(z.boolean()),
  primary: z.optional(z.boolean()),
})

export const stravaStatusSchema = z.object({
  configured: z.optional(z.boolean()),
  source: z.optional(z.nullable(z.string())),
  clientId: z.optional(z.nullable(z.string())),
  connected: z.boolean(),
  athlete: z.optional(z.nullable(z.string())),
  lastSync: z.optional(z.nullable(z.number())),
  lastError: z.nullish(z.object({ at: z.number(), message: z.string() })),
  shoes: z._default(z.array(shoeSchema), []),
  webhook: z.optional(z.boolean()),
  historyDone: z.optional(z.boolean()),
  withoutDetail: z.optional(z.number()),
})

const okSchema = z.looseObject({})

export type StravaStatus = z.infer<typeof stravaStatusSchema>
export type Shoe = z.infer<typeof shoeSchema>

export function fetchStravaStatus(client: ApiClient = api): Promise<StravaStatus> {
  return client.request('/api/strava/status', { schema: stravaStatusSchema })
}

export function saveStravaConfig(clientId: string, clientSecret: string, client: ApiClient = api): Promise<unknown> {
  return client.request('/api/strava/config', { method: 'POST', body: { clientId, clientSecret }, schema: okSchema })
}

export function removeStravaConfig(client: ApiClient = api): Promise<unknown> {
  return client.request('/api/strava/config/remove', { method: 'POST', schema: okSchema })
}

export function disconnectStrava(client: ApiClient = api): Promise<unknown> {
  return client.request('/api/strava/disconnect', { method: 'POST', schema: okSchema })
}

export function syncStrava(client: ApiClient = api): Promise<unknown> {
  return client.request('/api/strava/sync', { method: 'POST', schema: okSchema })
}

export function setStravaWebhook(on: boolean, client: ApiClient = api): Promise<unknown> {
  return client.request(on ? '/api/strava/webhook/enable' : '/api/strava/webhook/disable', { method: 'POST', schema: okSchema })
}

/** Where the browser goes to link Strava (a redirect to Strava's authorisation page). */
export const STRAVA_CONNECT_URL = '/api/strava/connect'
