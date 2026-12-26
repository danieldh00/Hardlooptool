import { z } from 'zod/mini'

import { SPORTS } from '@/domain/sport'

import { streamsSchema } from './activities'
import { api, type ApiClient } from './http'

/** Workouts per person from the Apple Watch (`/api/people/*`): the own ones, and those of who shares them. */
const workoutSchema = z.object({
  id: z.string(),
  own: z.boolean(),
  person: z.string(),
  sport: z.enum(SPORTS),
  /** Epoch milliseconds. */
  startedAt: z.number(),
  seconds: z.number(),
  distance: z.nullable(z.number()),
  avgHr: z.number(),
  maxHr: z.number(),
})
export const personWorkoutsSchema = z.object({ workouts: z.array(workoutSchema) })
export const personWorkoutSchema = z.extend(workoutSchema, { streams: streamsSchema })
export const watchFeedSchema = z.object({
  active: z.boolean(),
  shared: z.boolean(),
  lastReceivedAt: z.nullable(z.string()),
  lastResult: z.nullable(z.string()),
  /** Only in the answer to switching on; the server keeps no copy. */
  token: z.optional(z.string()),
})

export type PersonWorkout = z.infer<typeof workoutSchema>
export type PersonWorkoutDetail = z.infer<typeof personWorkoutSchema>
export type WatchFeed = z.infer<typeof watchFeedSchema>

export async function fetchPersonWorkouts(client: ApiClient = api): Promise<PersonWorkout[]> {
  return (await client.request('/api/people/workouts', { schema: personWorkoutsSchema })).workouts
}

export function fetchPersonWorkout(id: string, client: ApiClient = api): Promise<PersonWorkoutDetail> {
  return client.request(`/api/people/workouts/${encodeURIComponent(id)}`, { schema: personWorkoutSchema })
}

export function removePersonWorkout(id: string, client: ApiClient = api): Promise<unknown> {
  return client.request(`/api/people/workouts/${encodeURIComponent(id)}`, { method: 'DELETE', schema: z.looseObject({}) })
}

export function fetchWatchFeed(client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed', { schema: watchFeedSchema })
}

export function startWatchFeed(client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed', { method: 'POST', schema: watchFeedSchema })
}

export function stopWatchFeed(client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed', { method: 'DELETE', schema: watchFeedSchema })
}

export function shareWatchFeed(shared: boolean, client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed/shared', { method: 'PUT', body: { shared }, schema: watchFeedSchema })
}
