<script setup lang="ts">
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import * as Stats from '@/domain/stats'

/** Month calendar (Monday first). `events` maps an ISO day to short labels; `done` days get the accent colour. */
export interface MonthEvent {
  text: string
  done?: boolean
}
const props = defineProps<{ today: string; events: Record<string, MonthEvent[]>; selected?: string }>()
const emit = defineEmits<{ select: [day: string] }>()

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
const WEEKDAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
/** First day of the shown month. */
const first = ref(`${props.today.slice(0, 7)}-01`)
const title = computed(() => `${MONTHS[Number(first.value.slice(5, 7)) - 1] ?? ''} ${first.value.slice(0, 4)}`)
const cells = computed(() => {
  const start = Stats.weekStart(first.value)
  const month = first.value.slice(0, 7)
  const nextMonth = Stats.addDays(first.value, 31).slice(0, 7)
  const last = Stats.addDays(`${nextMonth}-01`, -1)
  const end = Stats.addDays(Stats.weekStart(last), 6)
  const total = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1
  return Array.from({ length: total }, (_, index) => {
    const day = Stats.addDays(start, index)
    return { day, number: Number(day.slice(8)), other: day.slice(0, 7) !== month }
  })
})

function shift(by: number): void {
  const year = Number(first.value.slice(0, 4))
  const month = Number(first.value.slice(5, 7)) - 1 + by
  const date = new Date(Date.UTC(year, month, 1))
  first.value = `${String(date.getUTCFullYear())}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`
}
</script>

<template>
  <div class="month-grid">
    <div class="month-head">
      <h3>{{ title }}</h3>
      <span>
        <AppButton
          size="small"
          aria-label="Vorige maand"
          @click="shift(-1)"
        >‹</AppButton>{{ ' ' }}
        <AppButton
          size="small"
          aria-label="Volgende maand"
          @click="shift(1)"
        >›</AppButton>
      </span>
    </div>
    <div class="month-days">
      <span
        v-for="label in WEEKDAYS"
        :key="label"
        class="muted small"
      >{{ label }}</span>
      <button
        v-for="cell in cells"
        :key="cell.day"
        type="button"
        class="month-cell"
        :class="{ other: cell.other, today: cell.day === today, selected: cell.day === selected }"
        @click="emit('select', cell.day)"
      >
        <span class="small">{{ cell.number }}</span>
        <i
          v-for="(event, index) in (events[cell.day] ?? []).slice(0, 2)"
          :key="index"
          :class="{ done: event.done }"
        >{{ event.text }}</i>
      </button>
    </div>
  </div>
</template>
