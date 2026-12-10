<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router'

/** App shell: same DOM as the legacy PWA so the copied stylesheet applies 1:1. */
const route = useRoute()

const tabs = [
  { to: '/', icon: '🏃', label: 'Trainingen', name: 'home' },
  { to: '/plan', icon: '📆', label: 'Planning', name: 'plan' },
  { to: '/route', icon: '🗺️', label: 'Route', name: 'route' },
  { to: '/coach', icon: '🎯', label: 'Coach', name: 'coach' },
  { to: '/history', icon: '📅', label: 'Geschiedenis', name: 'history' },
  { to: '/settings', icon: '⚙️', label: 'Instellingen', name: 'settings' },
] as const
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
      >
      Hardlopen
    </RouterLink>
  </header>
  <main>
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
      :class="{ active: route.name === tab.name }"
    >
      <span>{{ tab.icon }}</span>{{ tab.label }}
    </RouterLink>
  </nav>
</template>
