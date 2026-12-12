<script setup lang="ts">
import { computed } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import SegmentBar from '@/components/ui/SegmentBar.vue'
import { formatDay, isoDay, stripSegments, suggestionQueue, summaryChips } from '@/domain/app-data'
import { Store, track } from '@/domain/storage'
import * as Workout from '@/domain/workout'
import type { Preset, TrainingRecord } from '@/domain/workout'

/** Hero card of Home: today's planned training, else the next planned one, else the next in the followed schema. One start button. */
const next = computed<{ training: TrainingRecord | Preset; ref: string; day: string | null } | null>(() => {
  track()
  const today = isoDay()
  const planned = Store.trainings
    .all()
    .flatMap((training) => (training.plannedDates ?? []).filter((day) => day >= today).map((day) => ({ training, day })))
    .sort((a, b) => a.day.localeCompare(b.day))[0]
  if (planned) return { training: planned.training, ref: planned.training.id, day: planned.day }
  const presetId = suggestionQueue()[0]?.replace('preset:', '')
  const preset = presetId ? Workout.findPreset(presetId) : null
  return preset ? { training: preset, ref: `preset:${preset.presetId}`, day: null } : null
})

const label = computed(() => {
  if (!next.value) return ''
  if (next.value.day === null) return 'Volgende in je schema'
  return next.value.day === isoDay() ? 'Vandaag' : formatDay(next.value.day)
})
</script>

<template>
  <AppCard
    v-if="next"
    class="hero"
  >
    <span class="kicker">{{ label }}</span>
    <h2>{{ next.training.name }}</h2>
    <SegmentBar
      :segments="stripSegments(Workout.flatten(next.training))"
      size="large"
    />
    <ul class="segment-legend">
      <li
        v-for="chip in summaryChips(next.training)"
        :key="chip.kind"
      >
        <i :style="{ background: chip.color }" />{{ chip.label }} {{ chip.duration }}
      </li>
    </ul>
    <span class="muted small">≈ {{ Workout.formatDuration(Workout.totalDuration(next.training)) }} totaal</span>
    <AppButton
      variant="primary"
      :to="`/run/${encodeURIComponent(next.ref)}`"
    >
      <AppIcon name="play" /> Start training
    </AppButton>
  </AppCard>
</template>
