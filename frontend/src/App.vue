<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'

import { online, statusText, syncNow, toast, updateStatus } from '@/composables/useAppState'
import { session } from '@/session'

/**
 * App shell: same DOM as the legacy PWA (topbar, status bar, `#app`, tabs, toast), so the copied
 * stylesheet applies 1:1.
 */
const route = useRoute()

const tabs = [
  { to: '/', icon: '🏃', label: 'Trainingen', name: 'home' },
  { to: '/plan', icon: '📆', label: 'Planning', name: 'plan' },
  { to: '/route', icon: '🗺️', label: 'Route', name: 'route' },
  { to: '/coach', icon: '🎯', label: 'Coach', name: 'coach' },
  { to: '/history', icon: '📅', label: 'Geschiedenis', name: 'history' },
  { to: '/settings', icon: '⚙️', label: 'Instellingen', name: 'settings' },
] as const

/** The first path segment decides the active tab (`/edit/x` belongs to no tab, like the legacy app). */
const section = computed(() => (typeof route.name === 'string' ? route.name : ''))

watch(
  () => route.name === 'run',
  (running) => {
    document.body.classList.toggle('running', running)
  },
  { immediate: true },
)

let minuteTimer: ReturnType<typeof setInterval> | undefined

function onVisible(): void {
  if (document.visibilityState === 'visible' && route.name !== 'run' && session.user !== null) void syncNow()
}

function onOnline(): void {
  online.value = true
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
    if (user !== null) void syncNow()
  },
  { immediate: true },
)

onMounted(() => {
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)
  minuteTimer = setInterval(onVisible, 60 * 1000)
})

onBeforeUnmount(() => {
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  document.removeEventListener('visibilitychange', onVisible)
  clearInterval(minuteTimer)
})

</script>

<template>
  <header class="topbar">
    <RouterLink
      to="/"
      class="brand"
    >
      <img
        src="/icons/icon-192.png"
        alt=""
        width="28"
        height="28"
      > Hardlopen
    </RouterLink>
  </header>
  <div
    id="status"
    class="status"
    :hidden="statusText === ''"
  >
    {{ statusText }}
  </div>
  <main id="app">
    <RouterView />
  </main>
  <nav
    v-if="route.name !== 'login'"
    class="tabs"
  >
    <RouterLink
      v-for="tab in tabs"
      :key="tab.name"
      :to="tab.to"
      :class="{ active: section === tab.name }"
    >
      <span>{{ tab.icon }}</span>{{ tab.label }}
    </RouterLink>
  </nav>
  <div
    id="toast"
    class="toast"
    :hidden="!toast.visible.value"
  >
    {{ toast.text.value }}
  </div>
</template>
