<script setup lang="ts">
import { computed } from 'vue'

/** The week as seven columns: solid = done (in the colour of the sport), open = still planned; the height is the time. */
export interface StripDay {
  /** ISO day, used as key. */
  day: string
  label: string
  text: string
  state?: 'done' | 'planned'
  today?: boolean
  bars?: { minutes: number; color: string; planned?: boolean }[]
}
const props = defineProps<{ days: StripDay[] }>()

const sum = (day: StripDay): number => (day.bars ?? []).reduce((total, bar) => total + bar.minutes, 0)
const most = computed(() => Math.max(45, ...props.days.map(sum)))
/** At least 16% so a short training stays visible. */
const height = (day: StripDay, minutes: number): string => `${String(Math.max(16, (minutes / Math.max(most.value, sum(day))) * 100))}%`
const said = (day: StripDay): string => {
  const total = sum(day)
  if (!day.state) return 'rust'
  return `${day.state === 'done' ? 'gedaan' : 'gepland'}${total > 0 ? `, ${String(Math.round(total))} minuten` : ''}`
}
</script>

<template>
  <div
    class="day-strip"
    role="list"
  >
    <div
      v-for="(item, index) in days"
      :key="item.day"
      class="day-cell"
      :class="[item.state ? `day-${item.state}` : undefined, { 'day-today': item.today }]"
      role="listitem"
      :aria-label="`${item.label} ${item.text}: ${said(item)}`"
    >
      <span aria-hidden="true">
        <i
          v-for="(bar, at) in item.bars ?? []"
          :key="at"
          :class="{ open: bar.planned }"
          :style="{ '--c': bar.color, height: height(item, bar.minutes), animationDelay: `${String(index * 60)}ms` }"
        ><b v-if="bar.minutes >= 1">{{ Math.round(bar.minutes) }}</b></i>
      </span>
      <small aria-hidden="true">{{ item.label }}</small>
      <strong aria-hidden="true">{{ item.text }}</strong>
    </div>
  </div>
</template>
