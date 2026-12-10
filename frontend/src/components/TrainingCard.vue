<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import ChipTag from '@/components/ui/ChipTag.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppButton from '@/components/ui/AppButton.vue'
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
  <AppCard as="article" class="training">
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
      <ChipTag
        v-for="chip in chips"
        :key="chip.kind"
       
      ><i :style="{ background: chip.color }" />{{ chip.label }} {{ chip.duration }}</ChipTag>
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
      <AppButton
        variant="primary"
        :to="`/run/${encodeURIComponent(id)}`"
      >
        ▶ Start
      </AppButton>
      <WatchLink :id="preset ? presetTrainingId(presetId) : own.id" />
      <AppButton
        v-if="preset"
        @click="copy"
      >
        Kopiëren en aanpassen
      </AppButton>
      <AppButton
        v-else
        :to="`/edit/${own.id}`"
      >
        Bewerken
      </AppButton>
    </div>
  </AppCard>
</template>
