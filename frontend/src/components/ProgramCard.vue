<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import { syncNow } from '@/composables/useAppState'
import { completedPresetIds, copyPreset, presetTrainingId } from '@/domain/app-data'
import * as Workout from '@/domain/workout'
import type { Program } from '@/domain/workout'
import EffortBars from '@/studio/EffortBars.vue'

import FollowButton from './FollowButton.vue'
import SchemaTrack from './SchemaTrack.vue'

/** Card of a multi-week programme: progress, the next training and the full list. */
const props = defineProps<{ program: Program; followed?: boolean }>()

const router = useRouter()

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
const weeks = computed(() => [...new Set(props.program.trainings.map((training) => training.week))])

async function copy(presetId: string): Promise<void> {
  const id = copyPreset(presetId)
  if (id === null) return
  void syncNow()
  await router.push(`/edit/${id}`)
}
</script>

<template>
  <section class="schema">
    <h2>{{ program.name }}</h2>
    <p class="schema-count">
      <strong>{{ count }}</strong> van {{ program.trainings.length }} trainingen gedaan
    </p>
    <SchemaTrack
      :trainings="track"
      :most="most"
    />
    <div
      v-if="next"
      class="session schema-next"
    >
      <h3>{{ next.name }}</h3>
      <p>{{ next.summary || next.notes }}</p>
      <EffortBars :steps="Workout.flatten(next)" />
      <div class="session-actions">
        <RouterLink
          class="round go"
          :to="`/run/${encodeURIComponent(`preset:${next.presetId}`)}`"
          :aria-label="`Start ${next.name}`"
        >
          <AppIcon name="play" />
        </RouterLink>
      </div>
    </div>
    <p v-else>
      <strong>Schema afgerond!</strong>
    </p>
    <details class="more">
      <summary>Over dit schema en alle trainingen</summary>
      <p class="muted">
        {{ program.description }}
      </p>
      <template
        v-for="week in weeks"
        :key="week"
      >
        <h3>Week {{ week }}</h3>
        <div
          v-for="training in program.trainings.filter((candidate) => candidate.week === week)"
          :key="training.presetId"
          :class="['schema-row', { done: isDone(training.presetId) }]"
        >
          <div>
            <strong><AppIcon
              v-if="isDone(training.presetId)"
              name="check"
            /> Training {{ training.session }}</strong>
            <HintText as="span">
              {{ training.summary || training.notes }} · {{ Workout.formatDuration(Workout.totalDuration(training)) }}
            </HintText>
          </div>
          <button
            type="button"
            class="icon"
            aria-label="Kopiëren en aanpassen"
            title="Kopiëren en aanpassen"
            @click="copy(training.presetId)"
          >
            <AppIcon name="edit" />
          </button>
          <RouterLink
            class="round"
            :to="`/run/${encodeURIComponent(`preset:${training.presetId}`)}`"
            :aria-label="`Start ${training.name}`"
          >
            <AppIcon name="play" />
          </RouterLink>
        </div>
      </template>
    </details>
    <FollowButton
      :id="program.id"
      :followed="followed === true"
    />
  </section>
</template>
