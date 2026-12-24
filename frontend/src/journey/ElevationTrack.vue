<script setup lang="ts">
import { computed } from 'vue'

import { along, type JourneyLine, type JourneyRoute } from './routes'

/** The heights of the whole route; slide a finger over it to travel along the land. */
const props = defineProps<{ route: JourneyRoute; line: JourneyLine; now: number; at: number }>()
const emit = defineEmits<{ travel: [f: number] }>()

const COLUMNS = 160
const HEIGHT = 40
const shape = computed(() => {
  const heights = Array.from({ length: COLUMNS + 1 }, (_, i) => along(props.line.h, i / COLUMNS))
  const low = Math.min(...heights)
  const high = Math.max(...heights, low + 150)
  return `M0 ${HEIGHT + 4}${heights.map((h, i) => `L${(i / COLUMNS) * 100} ${(HEIGHT - ((h - low) / (high - low)) * (HEIGHT - 4)).toFixed(2)}`).join('')}L100 ${HEIGHT + 4}Z`
})
const value = computed(() => Math.round(props.at * props.route.km))
</script>

<template>
  <div class="track">
    <svg
      viewBox="0 0 100 44"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <clipPath id="track-done"><rect
        x="0"
        y="0"
        :width="now * 100"
        height="44"
      /></clipPath>
      <path :d="shape" />
      <path
        class="done"
        :d="shape"
        clip-path="url(#track-done)"
      />
    </svg>
    <i :style="{ left: `${at * 100}%` }" />
    <input
      type="range"
      min="0"
      :max="Math.round(route.km)"
      :value="value"
      aria-label="Plek op de route"
      :aria-valuetext="`${value} van ${Math.round(route.km)} kilometer`"
      @input="emit('travel', Number(($event.target as HTMLInputElement).value) / route.km)"
    >
  </div>
</template>
