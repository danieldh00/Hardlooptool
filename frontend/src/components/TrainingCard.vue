<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import { syncNow } from '@/composables/useAppState'
import { copyPreset, formatDay, presetTrainingId, stripSegments, summaryChips, upcoming } from '@/domain/app-data'
import * as Workout from '@/domain/workout'
import type { Preset, TrainingRecord } from '@/domain/workout'

import WatchLink from './WatchLink.vue'

/** Card for an own training or a preset ("Voorbeelden"). */
const props = defineProps<{ training: TrainingRecord | Preset; preset?: boolean }>()

const router = useRouter()

const presetId = computed(() => ('presetId' in props.training ? props.training.presetId : ''))
const own = computed(() => props.training as TrainingRecord)
const id = computed(() => (props.preset ? `preset:${presetId.value}` : own.value.id))
const strip = computed(() => stripSegments(Workout.flatten(props.training)))
const chips = computed(() => summaryChips(props.training))
const planned = computed(() => upcoming(props.training as TrainingRecord))

/** Copies a preset to an own, editable training. */
async function copy(): Promise<void> {
  const id = copyPreset(presetId.value)
  if (id === null) return
  void syncNow()
  await router.push(`/edit/${id}`)
}
</script>

<template>
  <article class="card training">
    <div class="training-head">
      <h3>{{ training.name }}</h3>
      <span class="total">{{ Workout.formatDuration(Workout.totalDuration(training)) }}</span>
    </div>
    <div class="strip">
      <span
        v-for="(segment, index) in strip"
        :key="index"
        :style="{ flex: segment.flex, background: segment.color }"
      />
    </div>
    <div class="chips">
      <span
        v-for="chip in chips"
        :key="chip.kind"
        class="chip"
      ><i :style="{ background: chip.color }" />{{ chip.label }} {{ chip.duration }}</span>
    </div>
    <p
      v-if="training.notes"
      class="notes"
    >
      {{ training.notes }}
    </p>
    <p
      v-if="planned.length"
      class="muted small"
    >
      📆 Gepland: {{ planned.map(formatDay).join(', ') }}
    </p>
    <div class="actions">
      <RouterLink
        class="btn primary"
        :to="`/run/${encodeURIComponent(id)}`"
      >
        ▶ Start
      </RouterLink>
      <WatchLink :id="preset ? presetTrainingId(presetId) : own.id" />
      <button
        v-if="preset"
        class="btn"
        @click="copy"
      >
        Kopiëren en aanpassen
      </button>
      <RouterLink
        v-else
        class="btn"
        :to="`/edit/${own.id}`"
      >
        Bewerken
      </RouterLink>
    </div>
  </article>
</template>
