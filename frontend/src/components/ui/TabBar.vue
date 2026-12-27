<script setup lang="ts">
import { RouterLink } from 'vue-router'

/** Bottom navigation with drawn icons (`#tab-<name>` in index.html); the sidebar on a desktop shows the names as well. */
export interface TabItem {
  to: string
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
      <svg aria-hidden="true"><use :href="`#tab-${tab.name}`" /></svg>
      <span class="visually-hidden">{{ tab.label }}</span>
    </RouterLink>
  </nav>
</template>
