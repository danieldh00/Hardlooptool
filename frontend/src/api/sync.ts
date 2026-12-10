import { z } from 'zod'

import { Store } from '@/domain/storage'
import type { Activity, HistoryRecord } from '@/domain/types'
import type { TrainingRecord } from '@/domain/workout'

import { api, type ApiClient } from './http'

/**
 * Sync with the server (contract unchanged from the legacy app): local changes go up, the full server
 * state comes down. Last `updatedAt` wins, deletions are tombstones. Records are validated on their
 * identifying fields; the full shape is enforced by the server.
 */
const recordSchema = z.looseObject({
  id: z.string(),
  updatedAt: z.number(),
  deleted: z.boolean().optional(),
})

const syncResultSchema = z.object({
  trainings: z.array(recordSchema),
  history: z.array(recordSchema),
  profile: z.array(recordSchema).default([]),
  activities: z.array(recordSchema).default([]),
})

function stripDirty<T extends { dirty?: boolean }>(record: T): Omit<T, 'dirty'> {
  const { dirty: _dirty, ...rest } = record
  return rest
}

let syncing: Promise<void> | null = null

/**
 * Sends local changes and takes over the full server state. Parallel calls share one promise.
 * Throws `ApiError` 401 when signed out; network errors leave the local changes in place.
 */
export function sync(client: ApiClient = api): Promise<void> {
  syncing ??= (async () => {
    const payload = {
      trainings: Store.trainings.dirty().map(stripDirty),
      history: Store.history.dirty().map(stripDirty),
      profile: Store.profile.dirty().map(stripDirty),
    }
    const result = await client.request('/api/sync', { method: 'POST', body: payload, schema: syncResultSchema })
    Store.trainings.applyServer(result.trainings as unknown as TrainingRecord[])
    Store.history.applyServer(result.history as unknown as HistoryRecord[])
    Store.profile.applyServer(result.profile)
    Store.activities.applyServer(result.activities as unknown as Activity[])
    Store.setLastSync(Date.now())
  })().finally(() => {
    syncing = null
  })
  return syncing
}

/** Number of local changes waiting to be sent. */
export function pendingChanges(): number {
  return Store.trainings.dirty().length + Store.history.dirty().length + Store.profile.dirty().length
}
