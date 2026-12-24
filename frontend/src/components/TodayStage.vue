<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

import { choicesFor, sportOfToday } from '@/composables/useToday'
import type { SportKind } from '@/domain/sport'
import { Store, track } from '@/domain/storage'
import { flatten, formatDuration, totalDuration } from '@/domain/workout'
import EffortBars from '@/studio/EffortBars.vue'
import { SPORTS } from '@/studio/engine.js'
import SceneStage from '@/studio/SceneStage.vue'
import SportPicker from '@/studio/SportPicker.vue'

/** The opening of the app: the athlete in the landscape of the chosen sport, the training for today and one start button. */
const sport = ref<SportKind>(sportOfToday())
const turn = ref(0)
watch(sport, () => {
  turn.value = 0
})
const active = computed(() => {
  track()
  const run = Store.activeRun()
  return run && !run.finished ? run : null
})
const title = computed(() => SPORTS.find((item) => item.id === sport.value)?.name ?? 'Hardlopen')
const choices = computed(() => choicesFor(sport.value))
const choice = computed(() => choices.value[turn.value % Math.max(1, choices.value.length)])
const steps = computed(() => (choice.value ? flatten(choice.value.training) : []))
</script>

<template>
  <SceneStage
    class="today"
    :sport="sport"
    :title="title"
  >
    <div
      v-if="choice"
      class="today-plan"
    >
      <span class="today-label">{{ choice.label }}</span>
      <h2>{{ choice.training.name }}</h2>
      <p>
        {{ formatDuration(totalDuration(choice.training)) }}
        <button
          v-if="choices.length > 1"
          type="button"
          @click="turn += 1"
        >
          Andere training
        </button>
      </p>
      <EffortBars
        :key="choice.ref"
        :steps="steps"
      />
    </div>
    <RouterLink
      v-if="active"
      class="today-go"
      to="/run/active"
    >
      Verder met {{ active.name }}
    </RouterLink>
    <RouterLink
      v-else-if="choice"
      class="today-go"
      :to="`/run/${encodeURIComponent(choice.ref)}`"
      :aria-label="`Start ${choice.training.name}`"
    >
      Start
    </RouterLink>
    <SportPicker v-model="sport" />
  </SceneStage>
</template>
