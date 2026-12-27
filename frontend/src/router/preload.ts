import type { RouteRecordNormalized, Router } from 'vue-router'

/** Names of the screens in the tab bar (see App.vue). */
const TAB_ROUTES = ['home', 'dashboard', 'plan', 'history', 'jaar', 'settings']

function load(record: RouteRecordNormalized | undefined): void {
  const lazy = record?.components?.default
  if (typeof lazy === 'function') void (lazy as () => Promise<unknown>)().catch(() => undefined)
}

/**
 * Starts loading the code of the screen in the address bar right now, in parallel with the session check, instead of
 * after it (the router would only ask for it once the navigation guard finished).
 */
export function preloadCurrentRoute(router: Router, hash: string): void {
  const path = hash.replace(/^#/, '') || '/'
  for (const record of router.resolve(path).matched) load(record)
}

/** Runs `run` when the browser has nothing more important to do. */
export function whenIdle(run: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5000 })
  else setTimeout(run, 2000)
}

/** Once the first screen is shown and the browser is idle: fetch the other tab screens, so a menu tap does not wait for the network. */
export function prefetchTabRoutes(router: Router): void {
  whenIdle(() => {
    for (const name of TAB_ROUTES) load(router.getRoutes().find((record) => record.name === name))
  })
}

/** From then on the app also starts without internet, and push messages can arrive (service-worker.js). */
export function startServiceWorker(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) whenIdle(() => void navigator.serviceWorker.register('/sw.js').catch(() => undefined))
}
