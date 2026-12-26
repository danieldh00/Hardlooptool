<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import ChoiceRow from '@/components/ChoiceRow.vue'
import SlideChart from '@/components/SlideChart.vue'
import SportFilter from '@/components/SportFilter.vue'
import { currentDay } from '@/composables/useDay'
import { allSessions, sportsDone } from '@/composables/useSessions'
import { minutesText } from '@/composables/useWeek'
import { daysBetween, nextPeriod, periodStart, runningTotals, type Measure } from '@/domain/insight'
import { hasDistance, type SportKind } from '@/domain/sport'
import { addDays } from '@/domain/stats'

/** This month or year against the ones before it: the running total per day. */
const PERIODS = [{ value: 'month' as const, label: 'Maand' }, { value: 'year' as const, label: 'Jaar' }]
const COLORS = ['var(--accent)', '#8bb9cf', 'var(--heart)', 'var(--muted)']
const period = ref<'month' | 'year'>('month')
const sport = ref<SportKind | null>(null)
const measure = ref<Measure>('hours')
const measures = computed(() => {
  const far = sport.value === null || hasDistance(sport.value)
  return ([['hours', 'Tijd'], ['km', 'Afstand'], ['climb', 'Hoogtemeters'], ['count', 'Aantal']] as [Measure, string][])
    .filter(([value]) => far || value === 'hours' || value === 'count')
    .map(([value, label]) => ({ value, label }))
})
watch(measures, (list) => {
  if (!list.some((item) => item.value === measure.value)) measure.value = 'hours'
})

const shown = computed(() => (sport.value ? allSessions.value.filter((session) => session.sport === sport.value) : allSessions.value))
const totals = computed(() => runningTotals(shown.value, period.value, measure.value, currentDay.value))
const year = computed(() => periodStart(currentDay.value, 'year'))
const length = computed(() => (period.value === 'month' ? 31 : daysBetween(year.value, nextPeriod(year.value, 'year'))))
const now = computed(() => (totals.value[0]?.values.length ?? 1) - 1)
const at = ref(0)
watch([now, period], () => (at.value = now.value), { immediate: true })

const name = (start: string): string => (period.value === 'year' ? start.slice(0, 4) : new Date(`${start}T12:00:00`).toLocaleDateString('nl-NL', { month: 'long', year: start.slice(0, 4) === currentDay.value.slice(0, 4) ? undefined : 'numeric' }))
function text(value: number): string {
  if (measure.value === 'hours') return minutesText(value * 60)
  const whole = Math.round(value).toLocaleString('nl-NL')
  return measure.value === 'km' ? `${whole} km` : measure.value === 'climb' ? `${whole} m` : `${whole} keer`
}
/** Value of a period on the chosen day; one that is shorter keeps its last value, the current one stops at today. */
const valueAt = (index: number, day: number): number => {
  const values = totals.value[index]?.values ?? []
  return values[Math.min(day, values.length - 1)] ?? 0
}
const verdict = computed(() => {
  const [current, before] = totals.value
  if (!current || !before) return ''
  const part = before.sameDay > 0 ? Math.round((current.sameDay / before.sameDay - 1) * 100) : null
  const then = `${name(before.start)} op dezelfde dag`
  if (part === null) return current.sameDay > 0 ? `Meer dan in ${then}: toen stond je nog op nul.` : ''
  return part === 0 ? `Evenveel als in ${then}.` : `${String(Math.abs(part))}% ${part > 0 ? 'meer' : 'minder'} dan in ${then}.`
})
// The current period on top of the others.
const lines = computed(() => totals.value.map((total, index) => ({ name: name(total.start), color: COLORS[index] ?? 'var(--muted)', values: total.values.slice(0, length.value), strong: index === 0 })).reverse())
const ticks = computed(() =>
  period.value === 'month'
    ? [1, 8, 15, 22, 31].map((day) => ({ at: day - 1, text: String(day) }))
    : [['jan', 0], ['apr', 90], ['jul', 181], ['okt', 273]].map(([label, day]) => ({ at: Number(day), text: String(label) })),
)
const dayName = computed(() => (period.value === 'month' ? `Dag ${String(at.value + 1)}` : new Date(`${addDays(year.value, at.value)}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })))
const spoken = (index: number): string => totals.value.map((total, i) => `${name(total.start)} ${text(valueAt(i, index))}`).join(', ')
</script>

<template>
  <p
    v-if="allSessions.length === 0"
    class="muted"
  >
    Nog geen trainingen.
  </p>
  <div v-else>
    <SportFilter
      v-model="sport"
      :sports="sportsDone"
      all
    />
    <p class="figure">
      <strong>{{ text(totals[0]?.sameDay ?? 0) }}</strong> in {{ name(totals[0]?.start ?? currentDay) }}
    </p>
    <p
      v-if="verdict"
      class="lead-in"
    >
      {{ verdict }}
    </p>
    <ChoiceRow
      v-model="period"
      :options="PERIODS"
      label="Periode"
    />
    <SlideChart
      v-model:at="at"
      :lines="lines"
      :length="length"
      :ticks="ticks"
      :spoken="spoken"
      label="Dag in de periode"
    />
    <p class="muted compare-day">
      {{ dayName }}
    </p>
    <ul>
      <li
        v-for="(total, index) in totals"
        :key="total.start"
      >
        <i :style="{ background: COLORS[index] }" />
        <span>{{ name(total.start) }}</span>
        <strong>{{ index === 0 && at > now ? '–' : text(valueAt(index, at)) }}</strong>
        <small>{{ index === 0 ? 'tot nu' : `heel ${period === 'month' ? 'de maand' : 'het jaar'} ${text(total.total)}` }}</small>
      </li>
    </ul>
    <ChoiceRow
      v-model="measure"
      :options="measures"
      label="Wat tel je"
      class="compare-measure"
    />
  </div>
</template>

<style scoped>
.lead-in { margin: 0 0 16px; }
.compare-day { margin: 14px 0 0; }
ul { margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 18px 1fr auto; align-items: center; gap: 2px 10px; padding: 11px 0; border-bottom: 1px solid var(--line); }
li i { width: 18px; height: 4px; }
li span::first-letter { text-transform: uppercase; }
li strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.5rem; line-height: 1; font-variant-numeric: tabular-nums; }
li small { grid-column: 2 / -1; color: var(--muted); font-size: .9rem; }
.compare-measure { margin-top: 18px; }
</style>
