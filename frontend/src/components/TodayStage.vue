<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

import RunnerLines from '@/components/RunnerLines.vue'
import { choicesFor, resultOfToday, sportOfToday } from '@/composables/useToday'
import { nameParts } from '@/domain/app-data'
import { isDuo } from '@/domain/duo'
import type { SportKind } from '@/domain/sport'
import { Store, track } from '@/domain/storage'
import { flatten, formatDuration, totalDuration } from '@/domain/workout'
import EffortBars from '@/studio/EffortBars.vue'
import { SPORTS } from '@/studio/engine.js'
import SceneStage from '@/studio/SceneStage.vue'
import SportPicker from '@/studio/SportPicker.vue'

const TodayResult = defineAsyncComponent(() => import('@/components/TodayResult.vue'))

/**
 * The opening of the app: the athlete in the landscape of the chosen sport, the training for today and one start button.
 * After the training of today that place shows how it went; what comes next is one tap away.
 */
const sport = ref<SportKind>(sportOfToday())
const turn = ref(0)
const active = computed(() => {
  track()
  const run = Store.activeRun()
  return run && !run.finished ? run : null
})
const title = computed(() => SPORTS.find((item) => item.id === sport.value)?.name ?? 'Hardlopen')
const choices = computed(() => choicesFor(sport.value))
const done = computed(() => resultOfToday(sport.value))
// A training that arrives from the watch while this screen is open is shown right away.
watch([sport, () => done.value?.id], () => {
  turn.value = 0
})
/** The result is the first of the row, before the trainings to start. */
const place = computed(() => turn.value % Math.max(1, choices.value.length + (done.value ? 1 : 0)))
const result = computed(() => (active.value || place.value > 0 ? null : done.value))
const choice = computed(() => choices.value[place.value - (done.value ? 1 : 0)] ?? choices.value[0])
const steps = computed(() => (choice.value ? flatten(choice.value.training) : []))
const heading = computed(() => {
  const name = choice.value?.training.name ?? ''
  const { what, where } = nameParts(name)
  // Without a week in front of it the name stays as it is: "Week 1 – Training 1" says nothing without the week.
  return { above: [choice.value?.label, where.toLocaleLowerCase('nl')].filter(Boolean).join(', '), title: where ? what : name }
})
</script>

<template>
  <SceneStage
    class="today"
    :sport="sport"
    :title="title"
    :walking="Boolean(result)"
  >
    <SportPicker v-model="sport" />
    <TodayResult
      v-if="result"
      :run="result"
      @next="turn += 1"
    />
    <div
      v-else-if="choice"
      class="today-plan"
    >
      <span class="today-label">{{ heading.above }}</span>
      <h2>{{ heading.title }}</h2>
      <p>
        {{ formatDuration(totalDuration(choice.training)) }}
        <button
          v-if="choices.length > 1 || done"
          type="button"
          @click="turn += 1"
        >
          Andere training
        </button>
      </p>
      <RunnerLines
        v-if="isDuo(choice.training)"
        :training="choice.training"
        short
      />
      <EffortBars
        v-else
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
      v-else-if="choice && !result"
      class="today-go"
      :to="`/run/${encodeURIComponent(choice.ref)}`"
      :aria-label="`Start ${choice.training.name}`"
    >
      Start
    </RouterLink>
  </SceneStage>
</template>
