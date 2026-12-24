<script setup lang="ts">
import { SPORT_COLORS, SPORT_NAMES, type SportKind } from '@/domain/sport'

/** One row of sports to look at; "Alles" is the null choice. */
defineProps<{ sports: SportKind[]; all?: boolean }>()
const sport = defineModel<SportKind | null>({ required: true })
</script>

<template>
  <div
    v-if="sports.length > 1"
    class="sport-filter"
    role="group"
    aria-label="Toon sport"
    data-layout-scroll-x
  >
    <button
      v-if="all"
      type="button"
      :aria-pressed="sport === null"
      @click="sport = null"
    >
      Alles
    </button>
    <button
      v-for="kind in sports"
      :key="kind"
      type="button"
      :aria-pressed="sport === kind"
      :style="{ '--c': SPORT_COLORS[kind] }"
      @click="sport = kind"
    >
      {{ SPORT_NAMES[kind] }}
    </button>
  </div>
</template>
