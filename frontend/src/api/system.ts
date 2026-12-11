import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Version and updates (`/api/system/*`): the running version, the newest release and update requests. */
const updateSchema = z.object({
  status: z.enum(['pending', 'running', 'done', 'failed']),
  stalled: z.boolean(),
  fromVersion: z.string(),
  message: z.string().nullish(),
  requestedAt: z.number(),
  finishedAt: z.number().nullish(),
})

const versionSchema = z.object({
  version: z.string(),
  commit: z.string().nullable(),
  channel: z.enum(['stable', 'master']).nullable(),
  latest: z.object({ version: z.string(), url: z.string(), publishedAt: z.string().nullish(), checkedAt: z.number() }).nullable(),
  updateAvailable: z.boolean().nullable(),
  update: updateSchema.nullable(),
})
const okSchema = z.object({}).loose()

export type VersionInfo = z.infer<typeof versionSchema>
export type UpdateRequest = z.infer<typeof updateSchema>

export const fetchVersion = (client: ApiClient = api): Promise<VersionInfo> => client.request('/api/system/version', { schema: versionSchema })
export const checkForRelease = (client: ApiClient = api): Promise<unknown> => client.request('/api/system/check', { method: 'POST', schema: okSchema })
export const startUpdate = (password: string, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/system/update', { method: 'POST', body: { password }, schema: okSchema })
