<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'

import TabBar from '@/components/ui/TabBar.vue'
import { earlySyncBusy, online, showToast, statusText, syncNow, toast, updateStatus } from '@/composables/useAppState'
import { athleteUnknown, heightUnknown } from '@/composables/useAthlete'
import { refreshDay } from '@/composables/useDay'
import { refreshWhenOutdated } from '@/composables/useFreshBuild'
import { storageFull, Store } from '@/domain/storage'
import { recheckSession } from '@/router'
import { session } from '@/session'

/**
 * App shell: a veil behind the clock of the phone, the status bar, `#app`, tabs and toast.
 */
const route = useRoute()
const router = useRouter()
/** Waits for the first screen, so it does not compete with it; until then `ask` uses the question of the browser. */
const AskDialog = defineAsyncComponent(() => router.isReady().then(() => import('@/components/AskDialog.vue')))
/** Asked once per account, so nobody downloads this again after answering. */
const AthleteChoice = defineAsyncComponent(() => import('@/components/AthleteChoice.vue'))
/** Asked once and easy to put off: only on the screens with the athlete, never during a training. */
const HeightPrompt = defineAsyncComponent(() => import('@/components/HeightPrompt.vue'))
const askHeight = computed(() => heightUnknown.value && ['home', 'dashboard', 'pas'].includes(section.value) && !Store.settings().heightAsked)

const tabs = [
  { to: '/', label: 'Vandaag', name: 'home' },
  { to: '/dashboard', label: 'Dashboard', name: 'dashboard' },
  { to: '/plan', label: 'Plan', name: 'plan' },
  { to: '/history', label: 'Trainingen', name: 'history' },
  { to: '/jaar', label: 'Jaar', name: 'jaar' },
  { to: '/settings', label: 'Meer', name: 'settings' },
] as const

/** The first path segment decides the active tab (`/edit/x` belongs to no tab, like the legacy app). */
const section = computed(() => (typeof route.name === 'string' ? route.name : ''))

/** Screens that belong to another tab than Meer; the editor and a running training belong to none. */
const PARENTS: Record<string, string> = { week: 'plan', analyse: 'history', log: 'history', 'log-new': 'history', edit: '', run: '' }
const tab = computed(() => (tabs.some((item) => item.name === section.value) ? section.value : PARENTS[section.value] ?? (section.value === '' ? '' : 'settings')))

/** Screens that start with a full-bleed scene: the top bar lies over it. */
const stage = computed(() => ['home', 'dashboard', 'pas', 'jaar', 'login'].includes(section.value))

/** Screens with a desktop layout use the full content width; the rest stays a readable column. */
const wide = computed(() => ['home', 'dashboard', 'plan', 'route', 'pas', 'jaar'].includes(section.value))

watch(
  () => route.name === 'run',
  (running) => {
    document.body.classList.toggle('running', running)
  },
  { immediate: true },
)

watch(storageFull, (full) => {
  if (full) showToast('De opslag op dit toestel is vol. Je laatste wijziging is niet bewaard.')
})

let minuteTimer: ReturnType<typeof setInterval> | undefined
let buildTimer: ReturnType<typeof setInterval> | undefined

/** On return to the app and every ten minutes: is there a newer build? */
function checkBuild(): void {
  if (document.visibilityState === 'visible') void refreshWhenOutdated(() => route.name)
}

function onVisible(): void {
  refreshDay()
  if (document.visibilityState === 'visible') recheckSession()
  // After the finish the route is still 'run': that is when the server has to hear about it.
  const running = route.name === 'run' && Store.activeRun() !== null
  if (document.visibilityState === 'visible' && !running && session.user !== null) void syncNow()
}

function onOnline(): void {
  online.value = true
  recheckSession()
  void syncNow()
}

function onOffline(): void {
  online.value = false
  updateStatus()
}

// The first navigation (session check) can finish after the shell mounted: sync as soon as the user is known.
watch(
  () => session.user,
  (user) => {
    // The sync started in main.ts is already on its way; only sync again when there is none.
    if (user !== null && !earlySyncBusy()) void syncNow()
  },
  { immediate: true },
)

onMounted(() => {
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)
  document.addEventListener('visibilitychange', checkBuild)
  // The files of a new version are in: the page that opened from the previous one can move on.
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', checkBuild)
  minuteTimer = setInterval(onVisible, 60 * 1000)
  buildTimer = setInterval(checkBuild, 10 * 60 * 1000)
})

onBeforeUnmount(() => {
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  document.removeEventListener('visibilitychange', onVisible)
  document.removeEventListener('visibilitychange', checkBuild)
  if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', checkBuild)
  clearInterval(minuteTimer)
  clearInterval(buildTimer)
})

</script>

<template>
  <div
    :class="['topbar', { over: stage }]"
    aria-hidden="true"
  />
  <div
    id="status"
    :class="['status', { over: stage }]"
    :hidden="statusText === ''"
  >
    {{ statusText }}
  </div>
  <main
    id="app"
    :class="{ wide, 'stage-top': stage }"
  >
    <RouterView />
  </main>
  <TabBar
    v-if="route.name !== 'login'"
    :tabs="tabs"
    :active="tab"
  />
  <AthleteChoice v-if="athleteUnknown && section !== 'run'" />
  <AskDialog />
  <HeightPrompt v-if="askHeight" />
  <div
    id="toast"
    class="toast"
    :hidden="!toast.visible.value"
  >
    {{ toast.text.value }}
  </div>
</template>
