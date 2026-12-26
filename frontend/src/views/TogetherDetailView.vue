<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { fetchActivityDetail } from '@/api/activities'
import { messageOf } from '@/api/errors'
import { fetchPersonWorkout, removePersonWorkout, type PersonWorkoutDetail } from '@/api/people'
import TogetherChart from '@/components/TogetherChart.vue'
import TrainingChart from '@/components/TrainingChart.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { showToast } from '@/composables/useAppState'
import { ask } from '@/composables/useAsk'
import type { Streams } from '@/domain/analysis'
import { allWorkouts, formatDate, formatTime, speedText } from '@/domain/app-data'
import { hasDistance } from '@/domain/sport'
import { track } from '@/domain/storage'
import { comparable, heartOnClock, trainedTogether } from '@/domain/together'
import type { Run } from '@/domain/types'
import { formatDistance, formatDuration } from '@/domain/workout'

/** One training from an Apple Watch, next to the training in the app of the same moment when there is one. */
const route = useRoute()
const router = useRouter()

const workout = ref<PersonWorkoutDetail | null>(null)
const otherStreams = ref<Streams | null>(null)
const failure = ref('')

const other = computed<Run | null>(() => {
  track()
  const mine = workout.value
  if (!mine) return null
  return trainedTogether(mine, comparable(allWorkouts(), mine.own))
})

async function load(): Promise<void> {
  const id = String(route.params.id)
  workout.value = null
  otherStreams.value = null
  failure.value = ''
  try {
    const found = await fetchPersonWorkout(id)
    if (String(route.params.id) === id) workout.value = found
  } catch (error) {
    failure.value = messageOf(error, 'Ophalen lukte niet (offline?).')
  }
}
watch(() => route.params.id, () => void load(), { immediate: true })

/** The other heart rate line is extra: without it the numbers still stand next to each other. */
watch(() => other.value?.activity?.id, async (id) => {
  otherStreams.value = null
  if (!id) return
  try {
    const { streams } = await fetchActivityDetail(id)
    if (other.value?.activity?.id === id) otherStreams.value = streams ?? null
  } catch {
    otherStreams.value = null
  }
})

const names = computed(() => (workout.value?.own ? ['De ander', 'Jij'] : ['Jij', workout.value?.person ?? '']))
const people = computed(() => {
  const [mine, run, streams] = [workout.value, other.value, otherStreams.value]
  if (!mine || !run?.activity || !streams) return null
  const zero = Math.min(mine.startedAt, run.activity.startedAt)
  const list = [
    { name: names.value[0] ?? '', points: heartOnClock(streams, run.activity.startedAt, zero) },
    { name: names.value[1] ?? '', points: heartOnClock(mine.streams, mine.startedAt, zero) },
  ]
  return list.every((person) => person.points.length > 1) ? list : null
})

const paceOf = (meters: number | null | undefined, seconds: number): string =>
  meters && seconds && workout.value && hasDistance(workout.value.sport) ? speedText(workout.value.sport, meters / seconds) : '–'
const beats = (value: number | null | undefined): string => (value ? `${String(Math.round(value))} bpm` : '–')
const rows = computed(() => {
  const [mine, run] = [workout.value, other.value]
  if (!mine) return []
  const seconds = run ? run.activity?.movingTime || run.elapsed : 0
  const meters = run ? (run.activity?.distance ?? run.distance) : null
  return [
    { label: 'Afstand', values: [meters ? formatDistance(Math.round(meters)) : '–', mine.distance ? formatDistance(mine.distance) : '–'] },
    { label: 'Tijd', values: [formatDuration(Math.round(seconds)), formatDuration(mine.seconds)] },
    { label: 'Tempo', values: [paceOf(meters, seconds), paceOf(mine.distance, mine.seconds)] },
    { label: 'Hartslag gemiddeld', values: [beats(run?.activity?.avgHr ?? run?.avgHr), beats(mine.avgHr)] },
    { label: 'Hartslag hoogste', values: [beats(run?.activity?.maxHr), beats(mine.maxHr)] },
  ]
})

async function remove(): Promise<void> {
  const mine = workout.value
  if (!mine || !(await ask({ title: 'Training verwijderen?', text: 'Hij verdwijnt hier voor jullie allebei. In Apple Gezondheid blijft hij staan.', yes: 'Verwijderen', danger: true }))) return
  try {
    await removePersonWorkout(mine.id)
    void router.push('/samen')
  } catch (error) {
    showToast(messageOf(error, 'Verwijderen lukte niet'))
  }
}
</script>

<template>
  <section class="analysis">
    <PageHeader
      :title="!workout ? 'Training' : other ? 'Samen getraind' : workout.own ? 'Jouw training' : `Training van ${workout.person}`"
      back="Samen"
      back-to="/samen"
    />
    <template v-if="failure">
      <HintText>{{ failure }}</HintText>
      <AppButton @click="load">
        Opnieuw proberen
      </AppButton>
    </template>
    <HintText v-else-if="!workout">
      Training ophalen…
    </HintText>
    <template v-else>
      <p class="analysis-when muted">
        {{ formatDate(workout.startedAt) }} om {{ formatTime(workout.startedAt) }}
      </p>
      <TogetherChart
        v-if="people"
        :people="people"
      />
      <TrainingChart
        v-else-if="workout.streams.t.length > 1"
        :streams="workout.streams"
        :bands="[]"
        speed-label="Tempo"
        :pace-text="(pace: number) => `${speedText('run', 1000 / pace)}`"
      />
      <table class="together-table">
        <thead v-if="other">
          <tr>
            <td />
            <th
              v-for="name in names"
              :key="name"
              scope="col"
            >
              {{ name }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.label"
          >
            <th scope="row">
              {{ row.label }}
            </th>
            <td v-if="other">
              {{ row.values[0] }}
            </td>
            <td>{{ row.values[1] }}</td>
          </tr>
        </tbody>
      </table>
      <HintText v-if="!other">
        In de app staat geen training van dit moment om naast te leggen.
      </HintText>
      <HintText>Begin en einde zijn afgeleid uit de hartslagmetingen van de Watch en kunnen een paar minuten afwijken.</HintText>
      <AppButton
        v-if="workout.own"
        size="small"
        @click="remove"
      >
        Verwijderen
      </AppButton>
    </template>
  </section>
</template>

<style scoped>
.together-table { width: 100%; margin: 26px 0 14px; border-collapse: collapse; }
.together-table th, .together-table td { padding: 12px 0 12px 10px; border-bottom: 1px solid var(--line); text-align: right; }
.together-table th[scope='row'] { padding-left: 0; color: var(--muted); font-weight: 500; text-align: left; }
.together-table td { font-family: var(--font-display); font-stretch: var(--narrow); font-weight: 640; font-size: 1.2rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
