<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { messageOf } from '@/api/errors'
import { fetchPersonWorkout, removePersonWorkout, type PersonWorkoutDetail } from '@/api/people'
import TogetherChart from '@/components/TogetherChart.vue'
import TogetherRepeats from '@/components/TogetherRepeats.vue'
import type { Moment } from '@/components/TogetherStage.vue'
import TogetherStimulus from '@/components/TogetherStimulus.vue'
import TrainingChart from '@/components/TrainingChart.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { showToast } from '@/composables/useAppState'
import { ask } from '@/composables/useAsk'
import { useTogether } from '@/composables/useTogether'
import { formatDate, formatTime, speedText } from '@/domain/app-data'
import { hasDistance } from '@/domain/sport'
import { stimulusOf } from '@/domain/stimulus'
import { heartAt, speedAt, stepAt } from '@/domain/together'
import { formatDistance, formatDuration } from '@/domain/workout'
import { reducedMotion } from '@/studio/scene'

// The drawing engine is large and only needed when there are two people to show.
const TogetherStage = defineAsyncComponent(() => import('@/components/TogetherStage.vue'))

/** One training from an Apple Watch, next to the training in the app of the same moment when there is one. */
const route = useRoute()
const router = useRouter()

const workout = ref<PersonWorkoutDetail | null>(null)
const failure = ref('')

const { other, loading, names, zero, people, steps, repeats, end } = useTogether(workout)
/** Moment on the shared clock, for the picture and the chart. */
const at = ref(0)
/** Opens in the middle of the first fast part, or a third of the way: the start itself shows two people standing still. */
watch(people, (now, before) => {
  if (now && !before) at.value = repeats.value[0] ? repeats.value[0].start + 40 : end.value / 3
})

async function load(): Promise<void> {
  const id = String(route.params.id)
  workout.value = null
  failure.value = ''
  try {
    const found = await fetchPersonWorkout(id)
    if (String(route.params.id) === id) workout.value = found
  } catch (error) {
    failure.value = messageOf(error, 'Ophalen lukte niet (offline?).')
  }
}
watch(() => route.params.id, () => void load(), { immediate: true })

const canRun = computed(() => ['run', 'walk', 'hike'].includes(workout.value?.sport ?? ''))
const moments = computed<Moment[]>(() => {
  const step = stepAt(steps.value, at.value)
  return (people.value ?? []).map((person, index) => {
    const speed = speedAt(person.streams, person.startedAt, zero.value, at.value)
    const hr = heartAt(person.points, at.value)
    return {
      name: person.name,
      sex: person.sex,
      speed,
      hr,
      share: hr && person.heartMax ? hr / person.heartMax : null,
      pace: speed === null ? 'Traint nu niet' : speed < 0.35 ? 'Staat stil' : speedText('run', speed),
      label: step?.labels[index] ?? '',
    }
  })
})
const stimuli = computed(() => (people.value ?? []).map((person) => ({ ...person, stimulus: stimulusOf(person.streams, person.heartMax) })))

const picture = useTemplateRef<HTMLElement>('picture')
function show(moment: number): void {
  at.value = moment + 40
  picture.value?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
}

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
      <HintText v-if="loading">
        Jullie hartslagen naast elkaar zetten…
      </HintText>
      <template v-else-if="people">
        <div
          v-if="canRun"
          ref="picture"
          class="together-picture"
        >
          <TogetherStage
            v-model:at="at"
            :people="moments"
            :end="end"
          />
        </div>
        <TogetherChart
          v-model:at="at"
          :people="people"
          :end="end"
          :quiet="canRun"
        />
        <TogetherStimulus
          :people="stimuli"
          :duo="steps.length > 0"
        />
        <TogetherRepeats
          v-if="repeats.length > 1"
          :names="names"
          :repeats="repeats"
          @pick="show"
        />
        <h2>Totaal</h2>
      </template>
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
      <HintText v-if="people && canRun">
        Hartslag en tempo zijn gemeten. De Watch stuurt geen route mee, dus hoe ver jullie uit elkaar liepen is niet bekend en staat niet in beeld.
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
.together-picture { scroll-margin-top: 80px; }
.together-table { width: 100%; margin: 26px 0 14px; border-collapse: collapse; }
.together-table th, .together-table td { padding: 12px 0 12px 10px; border-bottom: 1px solid var(--line); text-align: right; }
.together-table th[scope='row'] { padding-left: 0; color: var(--muted); font-weight: 500; text-align: left; }
.together-table td { font-family: var(--font-display); font-stretch: var(--narrow); font-weight: 640; font-size: 1.2rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
