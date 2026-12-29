import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Web Push (`/api/push/*`): public key, preferences, subscriptions. */
const prefsSchema = z.object({
  trainingDay: z._default(z.boolean(), false),
  dayTime: z._default(z.string(), '08:00'),
  weekly: z._default(z.boolean(), false),
  weeklyTime: z._default(z.string(), '19:00'),
  load: z._default(z.boolean(), false),
})

export const pushConfigSchema = z.object({
  publicKey: z.string(),
  devices: z._default(z.number(), 0),
  prefs: prefsSchema,
})

export type PushConfig = z.infer<typeof pushConfigSchema>
export type PushPrefs = z.infer<typeof prefsSchema>

const okSchema = z.looseObject({})
const subscribedSchema = z.looseObject({ devices: z.optional(z.number()) })
const testSchema = z.looseObject({ sent: z.optional(z.union([z.boolean(), z.number()])) })

export const fetchPushConfig = (client: ApiClient = api): Promise<PushConfig> => client.request('/api/push/config', { schema: pushConfigSchema })

export const savePushPrefs = (prefs: Partial<PushPrefs>, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/push/prefs', { method: 'POST', body: { prefs }, schema: okSchema })

export const subscribePush = (subscription: unknown, client: ApiClient = api): Promise<{ devices?: number | undefined }> =>
  client.request('/api/push/subscribe', { method: 'POST', body: { subscription }, schema: subscribedSchema })

export const unsubscribePush = (endpoint: string, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/push/unsubscribe', { method: 'POST', body: { endpoint }, schema: okSchema })

export const testPush = (client: ApiClient = api): Promise<{ sent?: boolean | number }> => client.request('/api/push/test', { method: 'POST', schema: testSchema })
