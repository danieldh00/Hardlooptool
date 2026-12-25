import { readonly, ref } from 'vue'

import { isoDay } from '@/domain/app-data'
import { storeVersion } from '@/domain/storage'

const day = ref(isoDay())

/** Today as 'YYYY-MM-DD'. The app can stay open for days, so screens follow this instead of reading the clock once. */
export const currentDay = readonly(day)

/** The app shell calls this every minute and when the app comes back into view. */
export function refreshDay(): void {
  const now = isoDay()
  if (now === day.value) return
  day.value = now
  // Lists that read the clock themselves are computed again as well.
  storeVersion.value += 1
}
