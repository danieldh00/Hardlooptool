import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Version and updates (`/api/system/*`): the running version, the newest release and update requests. */
const updateSchema = z.object({
  status: z.enum(['pending', 'running', 'done', 'failed']),
  stalled: z.boolean(),
  fromVersion: z.string(),
  message: z.nullish(z.string()),
  requestedAt: z.number(),
  finishedAt: z.nullish(z.number()),
})

const versionSchema = z.object({
  version: z.string(),
  commit: z.nullable(z.string()),
  channel: z.nullable(z.enum(['stable', 'master'])),
  latest: z.nullable(z.object({ version: z.string(), url: z.string(), publishedAt: z.nullish(z.string()), checkedAt: z.number() })),
  updateAvailable: z.nullable(z.boolean()),
  update: z.nullable(updateSchema),
})
const okSchema = z.looseObject({})

export type VersionInfo = z.infer<typeof versionSchema>
export type UpdateRequest = z.infer<typeof updateSchema>

export const fetchVersion = (client: ApiClient = api): Promise<VersionInfo> => client.request('/api/system/version', { schema: versionSchema })
export const checkForRelease = (client: ApiClient = api): Promise<unknown> => client.request('/api/system/check', { method: 'POST', schema: okSchema })
export const startUpdate = (password: string, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/system/update', { method: 'POST', body: { password }, schema: okSchema })
