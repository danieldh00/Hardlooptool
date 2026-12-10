import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Per-second samples of an activity (compact form: equal-length arrays). */
const streamsSchema = z.object({
  t: z.array(z.number()),
  d: z.array(z.number()),
  hr: z.array(z.number().nullable()).nullish(),
  alt: z.array(z.number().nullable()).nullish(),
  cad: z.array(z.number().nullable()).nullish(),
})

const lapSchema = z.object({
  start: z.number(),
  end: z.number(),
  distance: z.number(),
  name: z.string().nullish(),
})

/** Laps, streams and best efforts of one activity (`/api/activities/{id}/detail`). */
export const activityDetailSchema = z.object({
  activity: z
    .object({
      laps: z.array(lapSchema).nullish(),
      bestEfforts: z.record(z.string(), z.number()).nullish(),
    })
    .nullish(),
  streams: streamsSchema.nullish(),
})

export type ActivityDetail = z.infer<typeof activityDetailSchema>

export function fetchActivityDetail(id: string, client: ApiClient = api): Promise<ActivityDetail> {
  return client.request(`/api/activities/${encodeURIComponent(id)}/detail`, { schema: activityDetailSchema })
}

const importSchema = z.object({ imported: z.number(), skipped: z.number() })

/** Sends summaries of runs (Apple Health import) in one batch. */
export function importActivities(activities: unknown[], client: ApiClient = api): Promise<z.infer<typeof importSchema>> {
  return client.request('/api/activities/import', { method: 'POST', body: { activities }, schema: importSchema })
}
