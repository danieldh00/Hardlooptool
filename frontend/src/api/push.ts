import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Web Push (`/api/push/*`): public key, preferences, subscriptions. */
const prefsSchema = z.object({
  trainingDay: z.boolean().default(false),
  dayTime: z.string().default('08:00'),
  weekly: z.boolean().default(false),
  weeklyTime: z.string().default('19:00'),
  load: z.boolean().default(false),
})

export const pushConfigSchema = z.object({
  publicKey: z.string(),
  devices: z.number().default(0),
  prefs: prefsSchema,
})

export type PushConfig = z.infer<typeof pushConfigSchema>
export type PushPrefs = z.infer<typeof prefsSchema>

const okSchema = z.object({}).loose()
const testSchema = z.object({ sent: z.union([z.boolean(), z.number()]).optional() }).loose()

export const fetchPushConfig = (client: ApiClient = api): Promise<PushConfig> => client.request('/api/push/config', { schema: pushConfigSchema })

export const savePushPrefs = (prefs: Partial<PushPrefs>, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/push/prefs', { method: 'POST', body: { prefs }, schema: okSchema })

export const subscribePush = (subscription: unknown, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/push/subscribe', { method: 'POST', body: { subscription }, schema: okSchema })

export const unsubscribePush = (endpoint: string, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/push/unsubscribe', { method: 'POST', body: { endpoint }, schema: okSchema })

export const testPush = (client: ApiClient = api): Promise<{ sent?: boolean | number }> => client.request('/api/push/test', { method: 'POST', schema: testSchema })
