<script setup lang="ts">
import { computed, ref } from 'vue'

import AlertNote from '@/components/ui/AlertNote.vue'
import LoadLine from '@/components/LoadLine.vue'
import { minutesText } from '@/composables/useWeek'
import { allRuns, isoDay } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import type { SportKind } from '@/domain/sport'
import type { Run } from '@/domain/types'

const props = defineProps<{ workouts?: Run[]; sport?: SportKind | null }>()
const workouts = computed(() => props.workouts ?? allRuns())
const runs = computed(() => !props.workouts || props.sport === 'run')

/** Six weeks as columns, the streak, the load line and a pain advice. */
const weeks = computed(() => {
  track()
  return Stats.weekSummaries({ history: workouts.value, logged: Store.history.all(), trainings: Store.trainings.all(), weeks: 6, today: isoDay() })
})
const streak = computed(() => Stats.weekStreak({ history: workouts.value, today: isoDay() }))
const max = computed(() => Math.max(...weeks.value.map((week) => week.seconds), 1))
const painAdvice = computed(() => Boolean(weeks.value[0]?.pain && weeks.value[1]?.pain))

/** Oldest week on the left; tapping a column tells about that week. */
const columns = computed(() => [...weeks.value].reverse())
const picked = ref('')
const chosen = computed(() => weeks.value.find((week) => week.start === picked.value) ?? (weeks.value[0] as Stats.WeekSummary))

function label(week: Stats.WeekSummary): string {
  const index = weeks.value.indexOf(week)
  return index === 0 ? 'Deze week' : index === 1 ? 'Vorige week' : `Week ${String(week.week)}`
}

const comma = (value: number): string => String(value).replace('.', ',')
</script>

<template>
  <section class="weeks">
    <AlertNote v-if="painAdvice">
      Je meldt al twee weken pijn. Neem een paar dagen rust of train rustiger, en ga bij aanhoudende klachten naar een fysiotherapeut.
    </AlertNote>
    <details class="more">
      <summary>Weekoverzicht</summary>
    <p
      v-if="streak >= 2"
      class="streak"
    >
      <strong>{{ streak }}</strong> weken op rij
    </p>
    <div
      class="week-columns"
      role="group"
      aria-label="Weken"
    >
      <button
        v-for="(week, index) in columns"
        :key="week.start"
        type="button"
        :aria-pressed="week.start === chosen.start"
        @click="picked = week.start"
      >
        <b>{{ week.seconds ? minutesText(week.seconds / 60) : '' }}</b>
        <i :style="{ height: `${String((week.seconds / max) * 100)}%`, animationDelay: `${String(index * 60)}ms` }" />
        <span class="visually-hidden">{{ week.seconds ? ' in week ' : 'niets in week ' }}</span>
        <span>{{ week.week }}</span>
      </button>
    </div>
    <p class="week-line">
      <strong>{{ label(chosen) }}</strong>
      {{ chosen.runs }} {{ runs ? 'loopje' : 'training' }}{{ chosen.runs === 1 ? '' : runs ? 's' : 'en' }}{{ chosen.km ? `, ${comma(chosen.km)} km` : '' }}{{ chosen.planned && (runs || !sport) ? `, ${String(chosen.plannedDone)} van ${String(chosen.planned)} gepland gedaan` : '' }}{{ chosen.avgRpe ? `, zwaarte ${comma(chosen.avgRpe)}` : '' }}{{ chosen.pain ? `, ${String(chosen.pain)}× pijn` : '' }}
    </p>
    <LoadLine v-if="runs" />
    </details>
  </section>
</template>
