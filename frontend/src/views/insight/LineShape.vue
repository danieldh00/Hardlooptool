<script setup lang="ts">
import { computed } from 'vue'

import type { Line } from '@/domain/tracks'

/** The outline of a route, without a map. */
const props = defineProps<{ line: Line; color: string }>()
const points = computed(() => {
  const { lat, lon } = props.line
  const west = Math.min(...lon)
  const north = Math.max(...lat)
  const shrink = Math.cos((north * Math.PI) / 180)
  const wide = (Math.max(...lon) - west) * shrink
  const high = north - Math.min(...lat)
  const scale = 52 / Math.max(wide, high, 1e-6)
  return Array.from(lat, (value, i) => `${(30 + ((((lon[i] ?? 0) - west) * shrink) - wide / 2) * scale).toFixed(1)},${(30 + (north - value - high / 2) * scale).toFixed(1)}`).join(' ')
})
</script>

<template>
  <svg
    viewBox="0 0 60 60"
    width="60"
    height="60"
    aria-hidden="true"
  >
    <polyline
      :points="points"
      fill="none"
      :stroke="color"
      stroke-width="2.5"
      stroke-linejoin="round"
      stroke-linecap="round"
    />
  </svg>
</template>
