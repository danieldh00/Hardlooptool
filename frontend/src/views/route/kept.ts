import { reactive, shallowRef } from 'vue'

import { showToast } from '@/composables/useAppState'
import { forgetRoute, keepRoute, type KeptRoute, keptRoutes } from '@/domain/kept-routes'
import type { Route } from '@/domain/routeplan'
import type { SessionRoute } from '@/domain/session-route'

/** The routes saved on this device, and how far the map of the one being saved is. */
export const kept = shallowRef<KeptRoute[]>([])
export const keeping = reactive({ id: '', done: 0, total: 0 })

export async function loadKept(): Promise<void> {
  kept.value = await keptRoutes()
}

/** The saved route of a training has a fixed id, so a newer one takes its place. */
export const keptId = (ref: string): string => `training:${ref}`

export async function keepOnDevice(id: string, name: string, route: Route | SessionRoute): Promise<void> {
  if (keeping.id) return
  Object.assign(keeping, { id, done: 0, total: 0 })
  try {
    const saved = await keepRoute(id, name, route, (done, total) => { Object.assign(keeping, { done, total }) })
    if (!saved) showToast('Bewaren lukte niet: er is te weinig ruimte op dit toestel')
    else showToast(saved.whole ? 'Route en kaart staan op dit toestel' : 'Route bewaard, maar een deel van de kaart kwam niet binnen')
  } finally {
    keeping.id = ''
    await loadKept()
  }
}

export async function forget(id: string): Promise<void> {
  await forgetRoute(id)
  await loadKept()
}
