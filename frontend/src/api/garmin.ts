import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** The last failure of a connection; null once fetching worked again. */
export const lastErrorSchema = z.nullish(z.object({ at: z.number(), message: z.string() }))

/** Garmin link (`/api/garmin/*`): status of the personal API key. The key itself never comes back. */
export const garminStatusSchema = z.object({
  configured: z.boolean(),
  expiresOn: z.nullable(z.string()),
  daysLeft: z.nullable(z.number()),
  lastSync: z.nullish(z.number()),
  lastError: lastErrorSchema,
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

const dayRecord = z.record(z.string(), z.looseObject({}))

/** Stored Garmin days per kind (`sleep`, `hrv`, `stress`, `body_battery`, `summary`, `vo2max`), keyed by `YYYY-MM-DD`. */
export const garminDaysSchema = z.object({
  from: z.string(),
  to: z.string(),
  kinds: z.object({
    sleep: z._default(dayRecord, {}),
    hrv: z._default(dayRecord, {}),
    stress: z._default(dayRecord, {}),
    body_battery: z._default(dayRecord, {}),
    summary: z._default(dayRecord, {}),
    vo2max: z._default(dayRecord, {}),
  }),
})

export type GarminDays = z.infer<typeof garminDaysSchema>

const syncSchema = z.object({ stored: z.number(), activities: z._default(z.number(), 0) })

export type GarminSyncResult = z.infer<typeof syncSchema>

export function fetchGarminDays(from: string, to: string, client: ApiClient = api): Promise<GarminDays> {
  return client.request(`/api/garmin/days?from=${from}&to=${to}`, { schema: garminDaysSchema })
}

export function syncGarmin(days: number, client: ApiClient = api): Promise<GarminSyncResult> {
  return client.request('/api/garmin/sync', { method: 'POST', body: { days }, schema: syncSchema })
}
