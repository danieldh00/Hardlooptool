<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { messageOf } from '@/api/errors'
import { fetchPersonWorkouts, type PersonWorkout } from '@/api/people'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { allWorkouts } from '@/domain/app-data'
import { SPORT_COLORS, SPORT_NAMES } from '@/domain/sport'
import { track } from '@/domain/storage'
import { comparable, trainedTogether } from '@/domain/together'
import { formatDistance, formatDuration } from '@/domain/workout'

/** "Samen": trainings from the Apple Watch of the other person (when shared) or of yourself, newest first. */
const workouts = ref<PersonWorkout[] | null>(null)
const failure = ref('')

async function load(): Promise<void> {
  failure.value = ''
  try {
    workouts.value = await fetchPersonWorkouts()
  } catch (error) {
    failure.value = messageOf(error, 'Ophalen lukte niet (offline?).')
  }
}
onMounted(() => void load())

const rows = computed(() => {
  track()
  const runs = allWorkouts()
  return (workouts.value ?? []).map((workout) => {
    const date = new Date(workout.startedAt)
    return {
      ...workout,
      title: `${workout.own ? 'Jij' : workout.person}, ${SPORT_NAMES[workout.sport].toLowerCase()}`,
      weekday: date.toLocaleDateString('nl-NL', { weekday: 'short' }),
      day: date.getDate(),
      month: date.toLocaleDateString('nl-NL', { month: 'short' }),
      line: [workout.distance ? formatDistance(workout.distance) : '', `${String(workout.avgHr)} bpm gemiddeld`].filter(Boolean).join(', '),
      together: trainedTogether(workout, comparable(runs, workout.own)) !== null,
    }
  })
})
</script>

<template>
  <section>
    <PageHeader
      title="Samen"
      back="Meer"
    />
    <template v-if="failure">
      <HintText>{{ failure }}</HintText>
      <AppButton @click="load">
        Opnieuw proberen
      </AppButton>
    </template>
    <HintText v-else-if="!workouts">
      Trainingen ophalen…
    </HintText>
    <template v-else-if="!rows.length">
      <p>Hier staan trainingen die met een Apple Watch zijn opgenomen, naast je eigen training van dat moment. Er is nog niets binnen.</p>
      <p class="muted">
        Wie de Watch draagt, zet dit in het eigen account aan en kiest daar of de ander mee mag kijken.
      </p>
      <AppButton to="/settings/watch">
        Apple Watch koppelen
      </AppButton>
    </template>
    <ul
      v-else
      class="history"
    >
      <li
        v-for="row in rows"
        :key="row.id"
        :style="{ '--c': SPORT_COLORS[row.sport] }"
      >
        <div
          class="history-day"
          aria-hidden="true"
        >
          <small>{{ row.weekday }}</small><b>{{ row.day }}</b><small>{{ row.month }}</small>
        </div>
        <div class="history-text">
          <RouterLink
            class="history-open"
            :to="`/samen/${row.id}`"
          >
            {{ row.title }}
          </RouterLink>
          <span>{{ row.line }}</span>
          <span v-if="row.together">samen getraind</span>
        </div>
        <b class="history-time">{{ formatDuration(row.seconds) }}</b>
      </li>
    </ul>
  </section>
</template>
