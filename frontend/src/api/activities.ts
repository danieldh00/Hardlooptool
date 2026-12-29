import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Per-second samples of an activity (compact form: equal-length arrays). */
export const streamsSchema = z.object({
  t: z.array(z.number()),
  d: z.array(z.number()),
  hr: z.nullish(z.array(z.nullable(z.number()))),
  alt: z.nullish(z.array(z.nullable(z.number()))),
  cad: z.nullish(z.array(z.nullable(z.number()))),
  /** Power in watts. */
  pw: z.nullish(z.array(z.nullable(z.number()))),
  /** GPS track as [lat, lon] pairs, one per sample. */
  ll: z.nullish(z.array(z.tuple([z.number(), z.number()]))),
})

const lapSchema = z.object({
  start: z.number(),
  end: z.number(),
  distance: z.number(),
  name: z.nullish(z.string()),
})

/** Laps, streams and best efforts of one activity (`/api/activities/{id}/detail`). */
export const activityDetailSchema = z.object({
  activity: z.nullish(
    z.object({
      laps: z.nullish(z.array(lapSchema)),
      bestEfforts: z.nullish(z.record(z.string(), z.number())),
      description: z.nullish(z.string()),
    }),
  ),
  streams: z.nullish(streamsSchema),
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

const hiddenSchema = z.object({
  activities: z.array(z.object({ id: z.string(), name: z.string(), sport: z.string(), startedAt: z.number(), elapsed: z.number() })),
})
export type HiddenActivity = z.infer<typeof hiddenSchema>['activities'][number]
const okSchema = z.looseObject({})

/** Imported trainings that were hidden: gone for every list and total, until one is restored. */
export async function fetchHiddenActivities(client: ApiClient = api): Promise<HiddenActivity[]> {
  return (await client.request('/api/activities/hidden', { schema: hiddenSchema })).activities
}

export function hideActivity(id: string, client: ApiClient = api): Promise<unknown> {
  return client.request(`/api/activities/${encodeURIComponent(id)}/hide`, { method: 'POST', schema: okSchema })
}

export function restoreActivity(id: string, client: ApiClient = api): Promise<unknown> {
  return client.request(`/api/activities/${encodeURIComponent(id)}/restore`, { method: 'POST', schema: okSchema })
}
