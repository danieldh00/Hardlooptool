<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import ChoiceRow from '@/components/ChoiceRow.vue'
import SlideChart from '@/components/SlideChart.vue'
import HintText from '@/components/ui/HintText.vue'
import { currentDay } from '@/composables/useDay'
import { allSessions, heartLimits } from '@/composables/useSessions'
import { formAhead, formState, weekLoad, type FormState } from '@/domain/insight'
import { sportOf } from '@/domain/sport'
import { addDays, weekStart } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { totalDuration } from '@/domain/workout'

/** Fitness, fatigue and form over time, with the planned trainings carried on into the coming weeks. */
const AHEAD = 28
const SPANS = [{ value: 42, label: '6 weken' }, { value: 91, label: '3 maanden' }, { value: 182, label: 'Half jaar' }, { value: 365, label: 'Jaar' }, { value: 1095, label: '3 jaar' }]
const span = ref(91)

const planned = computed(() => {
  track()
  return Store.trainings.all().flatMap((training) => (training.plannedDates ?? []).map((day) => ({ day, sport: sportOf(training), minutes: totalDuration(training) / 60 })))
})
/** The future is only worth drawing when something is planned. */
const ahead = computed(() => (planned.value.some((item) => item.day > currentDay.value && item.day <= addDays(currentDay.value, AHEAD)) ? AHEAD : 0))
const curve = computed(() => formAhead(allSessions.value, planned.value, currentDay.value, span.value, ahead.value, heartLimits.value))
const todayIndex = computed(() => span.value - 1)
const at = ref(0)
watch(todayIndex, (index) => (at.value = index), { immediate: true })

const point = computed(() => curve.value[at.value])
const TEXTS: Record<FormState, { title: string; text: string }> = {
  rested: { title: 'Goed uitgerust', text: 'Klaar voor een wedstrijd of een zware training. Blijf je zo lang rusten, dan zakt je conditie.' },
  fresh: { title: 'Fris', text: 'Een mooi moment voor tempo of een wedstrijd.' },
  even: { title: 'In balans', text: 'Je traint wat je gewend bent en houdt je conditie op peil.' },
  building: { title: 'Aan het opbouwen', text: 'Je doet meer dan je gewend bent. Daar word je fitter van, als je ook rust neemt.' },
  strained: { title: 'Veel vermoeidheid', text: 'Je doet veel meer dan je gewend bent. Neem een paar rustige dagen.' },
}
const state = computed(() => (point.value ? formState(point.value) : null))
const dayText = (day: string, long = false): string => new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : span.value > 200 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })
const form = computed(() => (point.value ? Math.round(point.value.fitness - point.value.fatigue) : 0))
const signed = (value: number): string => (value > 0 ? `+${String(value)}` : String(value))
const ticks = computed(() => {
  const last = curve.value.length - 1
  return [0, Math.round(last / 2), last].map((index) => ({ at: index, text: dayText(curve.value[index]?.day ?? currentDay.value) }))
})
const lines = computed(() => [
  { name: 'Vermoeidheid', color: '#8fa6c0', values: curve.value.map((day) => day.fatigue), dashedFrom: todayIndex.value + 1 },
  { name: 'Conditie', color: 'var(--straw)', values: curve.value.map((day) => day.fitness), strong: true, dashedFrom: todayIndex.value + 1 },
])
const week = computed(() => (point.value ? weekLoad(allSessions.value, weekStart(point.value.day), heartLimits.value) : 0))
const spoken = (index: number): string => {
  const day = curve.value[index]
  return day ? `${dayText(day.day, true)}: conditie ${String(Math.round(day.fitness))}, vermoeidheid ${String(Math.round(day.fatigue))}` : ''
}
</script>

<template>
  <p
    v-if="allSessions.length === 0"
    class="muted"
  >
    Nog geen trainingen. Koppel <RouterLink to="/settings/strava">
      Strava
    </RouterLink> of loop je eerste.
  </p>
  <div
    v-else-if="point"
    class="form-insight"
  >
    <ChoiceRow
      v-model="span"
      :options="SPANS"
      label="Periode"
    />
    <p class="form-day muted">
      {{ dayText(point.day, true) }}{{ point.day > currentDay ? ', met je planning' : '' }}
    </p>
    <dl>
      <div class="fit">
        <dt>Conditie</dt><dd>{{ Math.round(point.fitness) }}</dd>
      </div>
      <div class="tired">
        <dt>Vermoeidheid</dt><dd>{{ Math.round(point.fatigue) }}</dd>
      </div>
      <div>
        <dt>Vorm</dt><dd>{{ signed(form) }}</dd>
      </div>
    </dl>
    <SlideChart
      v-model:at="at"
      :lines="lines"
      :length="curve.length"
      :ticks="ticks"
      :spoken="spoken"
      :mark="ahead ? todayIndex : undefined"
      label="Dag in de grafiek"
    />
    <div class="form-state">
      <template v-if="state">
        <h2>{{ TEXTS[state].title }}</h2>
        <p>{{ TEXTS[state].text }}</p>
      </template>
      <p v-else>
        Er zijn rond deze dag te weinig trainingen om iets over je vorm te zeggen.
      </p>
      <p
        v-if="point.day <= currentDay"
        class="muted"
      >
        Belasting in die week: {{ week }}.
      </p>
    </div>
    <HintText>
      Conditie is je gemiddelde belasting over zes weken, vermoeidheid die over een week. Vorm is het verschil. Belasting is tijd maal zwaarte, uit je eigen cijfer of je hartslag.<template v-if="ahead">
        Het gestippelde deel rekent door met wat er in je planning staat.
      </template>
    </HintText>
  </div>
</template>

<style scoped>
.form-day { margin: 0 0 10px; }
dl { display: grid; grid-template-columns: repeat(3, 1fr); margin: 0 0 16px; }
dt { color: var(--muted); font-size: .92rem; }
dd { margin: 2px 0 0; font-stretch: var(--narrow); font-weight: 640; font-size: 2.6rem; line-height: 1; font-variant-numeric: tabular-nums; }
dl div::after { content: ''; display: block; width: 26px; height: 4px; margin-top: 8px; background: transparent; }
dl .fit::after { background: var(--straw); }
dl .tired::after { height: 2px; background: #8fa6c0; }
.form-state { min-height: 9.5em; margin: 18px 0; }
.form-state h2 { margin: 0 0 6px; }
.form-state p { margin: 0 0 6px; }
</style>
