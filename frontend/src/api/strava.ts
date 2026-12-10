import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Strava link (`/api/strava/*`): status with shoes, API-app settings, sync, webhook and disconnect. */
const shoeSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  distance: z.number(),
  retired: z.boolean().optional(),
  primary: z.boolean().optional(),
})

export const stravaStatusSchema = z.object({
  configured: z.boolean().optional(),
  source: z.string().nullable().optional(),
  clientId: z.string().nullable().optional(),
  connected: z.boolean(),
  athlete: z.string().nullable().optional(),
  lastSync: z.number().nullable().optional(),
  shoes: z.array(shoeSchema).default([]),
  webhook: z.boolean().optional(),
})

const okSchema = z.object({}).loose()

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
