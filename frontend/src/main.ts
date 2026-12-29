import { createApp } from 'vue'

import App from './App.vue'
import { startEarlySync } from './composables/useAppState'
import { initTheme } from './composables/useTheme'
import router from './router'
import { prefetchTabRoutes, preloadCurrentRoute, startServiceWorker } from './router/preload'
import { loadSession, restoreUser } from './session'
import './assets/main.css'
import './assets/studio.css'

initTheme()
restoreUser()
// Everything the first screen needs starts at once: the session check, the code of the screen and the data sync.
loadSession().catch(() => undefined)
preloadCurrentRoute(router, window.location.hash)
startEarlySync()
createApp(App).use(router).mount('#root')
void router.isReady().then(() => {
  prefetchTabRoutes(router)
  startServiceWorker()
})
