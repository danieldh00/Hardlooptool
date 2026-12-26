<script setup lang="ts">
import { computed } from 'vue'

import type { ZoneTime } from '@/domain/effort'
import { formatDuration } from '@/domain/workout'

/** Time per zone, easiest on top: name and range, a bar and the time. */
const props = defineProps<{ zones: ZoneTime[]; format: (edge: number) => string; unit: string; tone: 'heart' | 'pace' }>()

const total = computed(() => props.zones.reduce((sum, zone) => sum + zone.seconds, 0) || 1)
const most = computed(() => Math.max(1, ...props.zones.map((zone) => zone.seconds)))
function range({ low, high }: ZoneTime): string {
  // For a pace the low edge is the slow one, so an open side reads the other way round.
  if (low === null) return `${props.tone === 'pace' ? 'langzamer dan' : 'tot'} ${props.format(high ?? 0)} ${props.unit}`
  if (high === null) return `${props.tone === 'pace' ? 'sneller dan' : 'vanaf'} ${props.format(low)} ${props.unit}`
  return `${props.format(low)} tot ${props.format(high)} ${props.unit}`
}
</script>

<template>
  <ol :class="['zone-times', tone]">
    <li
      v-for="(zone, index) in zones"
      :key="zone.label"
      :style="{ '--deep': 0.35 + index * 0.16 }"
    >
      <span>{{ zone.label }}<small>{{ range(zone) }}</small></span>
      <strong>{{ formatDuration(Math.round(zone.seconds)) }}<small>{{ Math.round((zone.seconds / total) * 100) }}%</small></strong>
      <i
        aria-hidden="true"
        :style="{ width: `${String((zone.seconds / most) * 100)}%` }"
      />
    </li>
  </ol>
</template>

<style scoped>
.zone-times { margin: 10px 0 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 1fr auto; gap: 6px 12px; align-items: end; padding: 9px 0; }
small { display: block; color: var(--muted); font-size: .88rem; font-family: var(--font-body); font-stretch: 100%; font-weight: 400; line-height: 1.3; }
strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; line-height: 1; text-align: right; font-variant-numeric: tabular-nums; }
strong small { margin-top: 3px; }
i { grid-column: 1 / -1; height: 8px; min-width: 2px; background: var(--heart); opacity: var(--deep); }
.pace i { background: var(--straw); }
</style>
