import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** The app on the Garmin watch (`/api/watch-app/*`): linked with the code it shows. */
export const watchAppSchema = z.object({
  /** When the watch was linked, epoch milliseconds; null without a watch. */
  pairedAt: z.nullable(z.number()),
})

export type WatchApp = z.infer<typeof watchAppSchema>

export function fetchWatchApp(client: ApiClient = api): Promise<WatchApp> {
  return client.request('/api/watch-app/status', { schema: watchAppSchema })
}

export function claimWatch(code: string, client: ApiClient = api): Promise<WatchApp> {
  return client.request('/api/watch-app/claim', { method: 'POST', body: { code }, schema: watchAppSchema })
}

export function removeWatch(client: ApiClient = api): Promise<WatchApp> {
  return client.request('/api/watch-app', { method: 'DELETE', schema: watchAppSchema })
}

/** The watch offers the route from its next start on. */
export function sendRoute(name: string, points: readonly { lat: number; lon: number }[], client: ApiClient = api): Promise<WatchApp> {
  return client.request('/api/watch-app/routes', { method: 'POST', body: { name, points: points.map(({ lat, lon }) => [lat, lon]) }, schema: watchAppSchema })
}
