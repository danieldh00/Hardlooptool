import { onBeforeUnmount, onMounted, readonly, ref, type Ref } from 'vue'

import { fetchActivityDetail } from '@/api/activities'
import { readCache, writeCache } from '@/domain/device-cache'
import { outsideNow, type Outside, type Spot } from '@/domain/outside'
import { Store } from '@/domain/storage'

/** Where to look up the weather: the place that was chosen, or else where the last training with GPS started. */
async function findSpot(): Promise<Spot | null> {
  const { weatherPlace, routeStart } = Store.settings()
  const chosen = weatherPlace ?? routeStart
  if (chosen) return chosen
  const last = Store.activities.all().filter((activity) => activity.detail === 'ok').sort((a, b) => b.startedAt - a.startedAt)[0]
  if (!last) return null
  const known = await readCache<Spot & { id: string }>('last-start')
  if (known?.id === last.id) return known
  const start = (await fetchActivityDetail(last.id).catch(() => null))?.streams?.ll?.[0]
  if (!start) return known
  const spot = { id: last.id, lat: start[0], lon: start[1] }
  await writeCache('last-start', spot)
  return spot
}

/** The weather outside now; looked up again when the app comes back into view. */
export function useOutside(): Readonly<Ref<Outside | null>> {
  const outside = ref<Outside | null>(null)
  const refresh = (): void => {
    if (document.visibilityState === 'visible') void outsideNow(findSpot).then((now) => { outside.value = now })
  }
  onMounted(() => {
    refresh()
    document.addEventListener('visibilitychange', refresh)
  })
  onBeforeUnmount(() => { document.removeEventListener('visibilitychange', refresh) })
  return readonly(outside)
}
