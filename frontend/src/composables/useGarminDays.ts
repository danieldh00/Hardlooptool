import { onBeforeUnmount, onMounted, shallowRef, watch, type ShallowRef } from 'vue'

import { fetchGarminDays, fetchGarminStatus, type GarminDays } from '@/api/garmin'
import { currentDay } from '@/composables/useDay'
import { addDays } from '@/domain/stats'

const AGAIN_AFTER = 15 * 60_000

/**
 * The stored Garmin data of the last `count` days; null without a watch or a connection. A phone resumes the app instead of
 * starting it, so the data is fetched again when the app comes back into view and when a new day starts.
 */
export function useGarminDays(count: number): Readonly<ShallowRef<GarminDays | null>> {
  const data = shallowRef<GarminDays | null>(null)
  let asked = 0
  async function load(): Promise<void> {
    asked = Date.now()
    try {
      const status = await fetchGarminStatus()
      data.value = status.configured ? await fetchGarminDays(addDays(currentDay.value, 1 - count), currentDay.value) : null
    } catch {
      // What was there stays; the next time the app comes into view tries again.
      asked = 0
    }
  }
  const back = (): void => {
    if (document.visibilityState === 'visible' && Date.now() - asked >= AGAIN_AFTER) void load()
  }
  onMounted(() => {
    void load()
    document.addEventListener('visibilitychange', back)
  })
  onBeforeUnmount(() => { document.removeEventListener('visibilitychange', back) })
  watch(currentDay, () => void load())
  return data
}
