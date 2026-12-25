import { z } from 'zod/mini'

import { Store } from '@/domain/storage'
import type { Activity, HistoryRecord } from '@/domain/types'
import type { TrainingRecord } from '@/domain/workout'

import { ApiError } from './errors'
import { api, type ApiClient } from './http'

/**
 * Sync with the server (contract unchanged from the legacy app): local changes go up, the full server
 * state comes down. Last `updatedAt` wins, deletions are tombstones. Records are validated on their
 * identifying fields; the full shape is enforced by the server.
 */
const recordSchema = z.looseObject({
  id: z.string(),
  updatedAt: z.number(),
  deleted: z.optional(z.boolean()),
})

const syncResultSchema = z.object({
  trainings: z.array(recordSchema),
  history: z.array(recordSchema),
  profile: z._default(z.array(recordSchema), []),
  activities: z._default(z.array(recordSchema), []),
})

function stripDirty<T extends { dirty?: boolean }>(record: T): Omit<T, 'dirty'> {
  const { dirty: _dirty, ...rest } = record
  return rest
}

type SyncResult = z.infer<typeof syncResultSchema>
type CollectionKey = 'trainings' | 'history' | 'profile'
interface Change {
  collection: CollectionKey
  record: { id: string; updatedAt: number; name?: string }
}

/** A record the server refuses. It stays on this device, marked as changed. */
export interface Rejected {
  name: string
  reason: string
}

/** Versions the server refused since the app started: not sent again until the record changes. */
const refused = new Map<string, number>()
const keyOf = ({ collection, record }: Change): string => `${collection}/${record.id}`

function changes(): Change[] {
  return (['trainings', 'history', 'profile'] as const)
    .flatMap((collection) => Store[collection].dirty().map((record): Change => ({ collection, record: stripDirty(record) })))
    .filter((change) => refused.get(keyOf(change)) !== change.record.updatedAt)
}

function push(client: ApiClient, batch: Change[]): Promise<SyncResult> {
  const of = (collection: CollectionKey) => batch.filter((change) => change.collection === collection).map((change) => change.record)
  return client.request('/api/sync', {
    method: 'POST',
    body: { trainings: of('trainings'), history: of('history'), profile: of('profile') },
    schema: syncResultSchema,
  })
}

/**
 * The server refuses a whole batch when one record is invalid. Halving the batch finds that record, so it never keeps
 * the other changes of this device from reaching the server.
 */
async function pushValid(client: ApiClient, batch: Change[], rejected: Rejected[]): Promise<SyncResult | null> {
  try {
    return await push(client, batch)
  } catch (error) {
    if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 422) || batch.length === 0) throw error
    const [only] = batch
    if (batch.length === 1 && only) {
      refused.set(keyOf(only), only.record.updatedAt)
      rejected.push({ name: only.record.name ?? 'Je gegevens', reason: error.userMessage })
      return null
    }
    const middle = Math.ceil(batch.length / 2)
    const first = await pushValid(client, batch.slice(0, middle), rejected)
    // Every answer holds the full state, so the last one is enough.
    return (await pushValid(client, batch.slice(middle), rejected)) ?? first
  }
}

function apply(result: SyncResult): void {
  Store.trainings.applyServer(result.trainings as unknown as TrainingRecord[])
  Store.history.applyServer(result.history as unknown as HistoryRecord[])
  Store.profile.applyServer(result.profile)
  Store.activities.applyServer(result.activities as unknown as Activity[])
  Store.setLastSync(Date.now())
}

let syncing: Promise<Rejected[]> | null = null

/**
 * Sends local changes and takes over the full server state. Parallel calls share one promise. Returns the records the
 * server refused in this run. Throws `ApiError` 401 when signed out; network errors leave the local changes in place.
 */
export function sync(client: ApiClient = api): Promise<Rejected[]> {
  syncing ??= (async () => {
    const rejected: Rejected[] = []
    apply((await pushValid(client, changes(), rejected)) ?? (await push(client, [])))
    // Changed while the request was on its way (a run that just finished): send that now, not at the next sync.
    const late = changes()
    if (late.length > 0) {
      const result = await pushValid(client, late, rejected)
      if (result) apply(result)
    }
    return rejected
  })().finally(() => {
    syncing = null
  })
  return syncing
}

export { pendingChanges } from './pending'
