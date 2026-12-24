<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed } from 'vue'

import AlertNote from '@/components/ui/AlertNote.vue'
import AppCard from '@/components/ui/AppCard.vue'
import LoadLine from '@/components/LoadLine.vue'
import { allRuns, isoDay } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import type { SportKind } from '@/domain/sport'
import type { Run } from '@/domain/types'
import { formatDuration } from '@/domain/workout'

const props = defineProps<{ workouts?: Run[]; sport?: SportKind | null }>()
const workouts = computed(() => props.workouts ?? allRuns())
const runs = computed(() => !props.workouts || props.sport === 'run')

/** Six-week overview with bars, the streak, the load line and a pain advice. */
const weeks = computed(() => {
  track()
  return Stats.weekSummaries({ history: workouts.value, logged: Store.history.all(), trainings: Store.trainings.all(), weeks: 6, today: isoDay() })
})
const streak = computed(() => Stats.weekStreak({ history: workouts.value, today: isoDay() }))
const max = computed(() => Math.max(...weeks.value.map((week) => week.seconds), 1))
const painAdvice = computed(() => Boolean(weeks.value[0]?.pain && weeks.value[1]?.pain))

function label(week: Stats.WeekSummary, index: number): string {
  return index === 0 ? 'Deze week' : index === 1 ? 'Vorige week' : `Week ${String(week.week)}`
}

const comma = (value: number): string => String(value).replace('.', ',')
</script>

<template>
  <AppCard class="weeks">
    <div class="section-head">
      <h3>Weekoverzicht</h3>
      <span
        v-if="streak >= 2"
        class="streak"
      >
        <AppIcon name="flame" /> {{ streak }} weken op rij
      </span>
    </div>
    <div
      v-for="(week, index) in weeks"
      :key="week.start"
      :class="['week-row', { current: week.current }]"
    >
      <span class="week-label">{{ label(week, index) }}</span>
      <div class="week-bar">
        <span :style="{ width: `${String((week.seconds / max) * 100)}%` }" />
      </div>
      <span class="week-time">{{ week.seconds ? formatDuration(week.seconds) : '–' }}</span>
      <span class="week-meta muted small">
        {{ week.runs }} {{ runs ? 'loopje' : 'training' }}{{ week.runs === 1 ? '' : runs ? 's' : 'en' }}{{ week.km ? ` · ${comma(week.km)} km` : '' }}{{ week.planned && (runs || !sport) ? ` · ${String(week.plannedDone)}/${String(week.planned)} gepland` : '' }}{{ week.avgRpe ? ` · RPE ${comma(week.avgRpe)}` : '' }}{{ week.pain ? ` · ${String(week.pain)}× pijn` : '' }}
      </span>
    </div>
    <LoadLine v-if="runs" />
    <AlertNote v-if="painAdvice">
      Je meldt al twee weken pijn. Neem een paar dagen rust of train rustiger, en ga bij aanhoudende klachten naar een fysiotherapeut.
    </AlertNote>
  </AppCard>
</template>
