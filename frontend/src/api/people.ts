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
export const personWorkoutSchema = z.extend(workoutSchema, {
  streams: streamsSchema,
  /** Man or woman, for the drawing: who wore the Watch, and the other account. */
  athlete: z.nullish(z.enum(['male', 'female'])),
  otherAthlete: z.nullish(z.enum(['male', 'female'])),
  /** Highest heart rate, estimated from the age or measured higher; null without a year of birth. */
  heartMax: z.nullish(z.number()),
})
export const watchFeedSchema = z.object({
  active: z.boolean(),
  shared: z.boolean(),
  /** Account whose trainings this feed delivers. */
  receiver: z.string(),
  /** Accounts to choose from. */
  people: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Who the receiver is, when that is another account. */
  other: z.nullable(z.object({ name: z.string(), shared: z.boolean(), athlete: z.nullable(z.enum(['male', 'female'])), birthYear: z.nullable(z.number()) })),
  /** Others whose feed delivers to this account. */
  senders: z.array(z.string()),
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

export function chooseWatchReceiver(receiver: string, client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed/receiver', { method: 'PUT', body: { receiver }, schema: watchFeedSchema })
}

/** Fills in what the app has to know about the other person this feed delivers to. */
export function describeWatchReceiver(details: Pick<NonNullable<WatchFeed['other']>, 'athlete' | 'birthYear'>, client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed/person', { method: 'PUT', body: details, schema: watchFeedSchema })
}

export function shareWatchFeed(shared: boolean, client: ApiClient = api): Promise<WatchFeed> {
  return client.request('/api/people/feed/shared', { method: 'PUT', body: { shared }, schema: watchFeedSchema })
}
