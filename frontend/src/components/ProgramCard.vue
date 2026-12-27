<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import { minutesText } from '@/composables/useWeek'
import { completedPresetIds, formatDay, isoDay, nameParts, presetTrainingId, upcoming } from '@/domain/app-data'
import { Store, track as trackStore } from '@/domain/storage'
import * as Workout from '@/domain/workout'
import type { Program } from '@/domain/workout'

import FollowButton from './FollowButton.vue'
import SchemaTrack from './SchemaTrack.vue'

/** A multi-week programme: how far it is and the trainings of this week. The other weeks and the explanation are one tap away. */
const props = defineProps<{ program: Program; followed?: boolean }>()

const done = computed(() => completedPresetIds())
const isDone = (presetId: string): boolean => done.value.has(presetTrainingId(presetId))
const count = computed(() => props.program.trainings.filter((training) => isDone(training.presetId)).length)
const next = computed(() => props.program.trainings.find((training) => !isDone(training.presetId)))
const track = computed(() =>
  props.program.trainings.map((training) => ({
    id: training.presetId,
    seconds: Workout.totalDuration(training),
    state: isDone(training.presetId) ? ('done' as const) : training.presetId === next.value?.presetId ? ('next' as const) : ('open' as const),
  })),
)
const most = computed(() => Math.max(...track.value.map((training) => training.seconds)))

const copies = computed(() => {
  trackStore()
  return new Map(Store.trainings.all().filter((training) => training.fromPreset && !training.planId).map((training) => [training.fromPreset, training]))
})
const weeks = computed(() =>
  [...new Set(props.program.trainings.map((training) => training.week))].map((week) => ({
    week,
    trainings: props.program.trainings.filter((training) => training.week === week).map((training) => {
      // The planned copy may have been adjusted, so that is the one to start.
      const copy = copies.value.get(training.presetId)
      const day = copy && upcoming(copy)[0]
      return {
        id: training.presetId,
        ref: copy?.id ?? `preset:${training.presetId}`,
        name: copy?.name ?? training.name,
        title: nameParts(training.name).what,
        done: isDone(training.presetId),
        next: training.presetId === next.value?.presetId,
        line: isDone(training.presetId) ? 'Gedaan' : [day ? (day === isoDay() ? 'Vandaag' : formatDay(day)) : '', minutesText(Workout.totalDuration(copy ?? training) / 60)].filter(Boolean).join(', '),
      }
    }),
  })),
)
const now = computed(() => weeks.value.find((entry) => entry.week === next.value?.week))
const later = computed(() => weeks.value.filter((entry) => entry !== now.value))
</script>

<template>
  <section class="schema">
    <h2>{{ program.name }}</h2>
    <p class="schema-count">
      <strong v-if="followed && next">Week {{ next.week }} van {{ weeks.length }}, </strong>{{ count }} van {{ program.trainings.length }} trainingen gedaan
    </p>
    <SchemaTrack
      :trainings="track"
      :most="most"
    />
    <template v-if="followed && now">
      <RouterLink
        v-for="training in now.trainings"
        :key="training.id"
        :class="['schema-row', { done: training.done, 'is-next': training.next }]"
        :to="`/run/${encodeURIComponent(training.ref)}`"
        :aria-label="`Open ${training.name}`"
      >
        <span><strong>{{ training.title }}</strong><small>{{ training.line }}</small></span>
        <AppIcon :name="training.done ? 'check' : 'chevron'" />
      </RouterLink>
    </template>
    <p v-else-if="!next">
      Je hebt het hele schema gedaan.
    </p>
    <details class="more">
      <summary>{{ followed && now ? 'Alle weken' : 'Bekijk het schema' }}</summary>
      <HintText>{{ program.description }}</HintText>
      <template
        v-for="entry in followed ? later : weeks"
        :key="entry.week"
      >
        <h3>Week {{ entry.week }}</h3>
        <RouterLink
          v-for="training in entry.trainings"
          :key="training.id"
          :class="['schema-row', { done: training.done }]"
          :to="`/run/${encodeURIComponent(training.ref)}`"
          :aria-label="`Open ${training.name}`"
        >
          <span><strong>{{ training.title }}</strong><small>{{ training.line }}</small></span>
          <AppIcon :name="training.done ? 'check' : 'chevron'" />
        </RouterLink>
      </template>
      <FollowButton
        v-if="followed"
        :id="program.id"
        followed
      />
    </details>
    <FollowButton
      v-if="!followed"
      :id="program.id"
      :followed="false"
    />
  </section>
</template>
