import { Store } from '@/domain/storage'

/**
 * Number of local changes waiting to be sent. Lives apart from `sync.ts` so the app shell can show it
 * without loading the sync client and its validation schemas.
 */
export function pendingChanges(): number {
  return Store.trainings.dirty().length + Store.history.dirty().length + Store.profile.dirty().length
}
