import { ref } from 'vue'

import { ApiError } from '@/api/errors'
import { pendingChanges } from '@/api/pending'
import { Store, track } from '@/domain/storage'

/**
 * App-wide state of the legacy shell: online/offline, sync and the toast. A 401 during sync is handled
 * by the API client (it sends the user to the sign-in page); other API errors keep the app "online".
 */
export const online = ref(true)
/** Current online state (a function, so a check after an `await` is not narrowed away). */
export const isOnline = (): boolean => online.value
export const statusText = ref('')
const toastText = ref('')
const toastVisible = ref(false)
let toastTimer: ReturnType<typeof setTimeout> | undefined

export const toast = { text: toastText, visible: toastVisible }

/** Shows a message for three seconds. */
export function showToast(message: string): void {
  toastText.value = message
  toastVisible.value = true
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastVisible.value = false
  }, 3000)
}

/** Updates the status bar: only visible offline. */
export function updateStatus(): void {
  track()
  const pending = pendingChanges()
  statusText.value = online.value
    ? ''
    : pending > 0
      ? `Offline — ${String(pending)} wijziging(en) worden later bewaard`
      : 'Offline — alles werkt gewoon door'
}

let earlySyncRunning = false

/**
 * Starts the first sync while the session check and the screen code load (one network round instead of two). The
 * app shell skips its own first sync while this one runs; if it fails (signed out), signing in syncs as usual.
 */
export function startEarlySync(): void {
  // A device that never synced is probably signed out: leave it to the sign-in flow.
  if (Store.lastSync() === 0) return
  earlySyncRunning = true
  void syncNow().finally(() => {
    earlySyncRunning = false
  })
}

/** True while the sync started by `startEarlySync` is still running. */
export function earlySyncBusy(): boolean {
  return earlySyncRunning
}

/** Syncs now. Never throws: offline means "later". */
export async function syncNow(): Promise<void> {
  try {
    // Loaded on first use: keeps the sync client and its schemas out of the main bundle.
    const { sync } = await import('@/api/sync')
    const [refused] = await sync()
    online.value = true
    if (refused) showToast(`${refused.name} staat alleen op dit toestel. ${refused.reason}`)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status === 0) online.value = false
  }
  updateStatus()
}
