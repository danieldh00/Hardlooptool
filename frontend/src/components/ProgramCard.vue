<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import { syncNow } from '@/composables/useAppState'
import { completedPresetIds, copyPreset, presetTrainingId } from '@/domain/app-data'
import * as Workout from '@/domain/workout'
import type { Program } from '@/domain/workout'

import FollowButton from './FollowButton.vue'

/** Card of a multi-week programme: progress, the next training and the full list. */
const props = defineProps<{ program: Program; followed?: boolean }>()

const router = useRouter()

const done = computed(() => completedPresetIds())
const isDone = (presetId: string): boolean => done.value.has(presetTrainingId(presetId))
const count = computed(() => props.program.trainings.filter((training) => isDone(training.presetId)).length)
const next = computed(() => props.program.trainings.find((training) => !isDone(training.presetId)))
const weeks = computed(() => [...new Set(props.program.trainings.map((training) => training.week))])

async function copy(presetId: string): Promise<void> {
  const id = copyPreset(presetId)
  if (id === null) return
  void syncNow()
  await router.push(`/edit/${id}`)
}
</script>

<template>
  <section>
    <PageHeader :title="`${followed ? 'Mijn schema' : 'Schema'}: ${program.name}`">
      <FollowButton
        :id="program.id"
        :followed="followed === true"
      />
    </PageHeader>
    <AppCard as="article" class="program">
      <p class="notes">
        {{ program.description }}
      </p>
      <div class="program-progress">
        <span :style="{ width: `${String((count / program.trainings.length) * 100)}%` }" />
      </div>
      <HintText>
        {{ count }} van {{ program.trainings.length }} trainingen gedaan
      </HintText>
      <div
        v-if="next"
        class="program-next"
      >
        <div>
          <strong>Volgende: {{ next.name }}</strong>
          <HintText as="span">{{ next.summary || next.notes }} · {{ Workout.formatDuration(Workout.totalDuration(next)) }}</HintText>
        </div>
        <AppButton
          variant="primary"
          :to="`/run/${encodeURIComponent(`preset:${next.presetId}`)}`"
        >
          <AppIcon name="play" /> Start
        </AppButton>
      </div>
      <p v-else>
        <strong>Schema afgerond!</strong>
      </p>
      <details>
        <summary>Alle trainingen</summary>
        <template
          v-for="week in weeks"
          :key="week"
        >
          <h4>Week {{ week }}</h4>
          <div
            v-for="training in program.trainings.filter((candidate) => candidate.week === week)"
            :key="training.presetId"
            :class="['program-row', { done: isDone(training.presetId) }]"
          >
            <span class="program-check"><AppIcon :name="isDone(training.presetId) ? 'check' : 'dot'" /></span>
            <div class="program-info">
              <strong>Training {{ training.session }}</strong>
              <HintText as="span">{{ training.summary || training.notes }} · {{ Workout.formatDuration(Workout.totalDuration(training)) }}</HintText>
            </div>
            <button
              class="icon"
              aria-label="Kopiëren en aanpassen"
              title="Kopiëren en aanpassen"
              @click="copy(training.presetId)"
            >
              <AppIcon name="edit" />
            </button>
            <AppButton
              size="small"
              :to="`/run/${encodeURIComponent(`preset:${training.presetId}`)}`"
            >
              <AppIcon name="play" />
            </AppButton>
          </div>
        </template>
      </details>
    </AppCard>
  </section>
</template>
