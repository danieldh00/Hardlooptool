<script setup lang="ts">
import { RouterLink } from 'vue-router'

import AppIcon from './AppIcon.vue'

/** Bottom navigation: the active tab is highlighted. */
export interface TabItem {
  to: string
  icon: string
  label: string
  name: string
}
defineProps<{ tabs: readonly TabItem[]; active: string }>()
</script>

<template>
  <nav
    class="tabs"
    aria-label="Hoofdmenu"
  >
    <RouterLink
      v-for="tab in tabs"
      :key="tab.name"
      :to="tab.to"
      :class="{ active: active === tab.name }"
      :aria-current="active === tab.name ? 'page' : undefined"
    >
      <span aria-hidden="true"><AppIcon :name="tab.icon" /></span>{{ tab.label }}
    </RouterLink>
  </nav>
</template>
