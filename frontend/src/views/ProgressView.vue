<script setup lang="ts">
import ChipTag from '@/components/ui/ChipTag.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import PageHeader from '@/components/ui/PageHeader.vue'
import LineChart from '@/components/LineChart.vue'
import SportFilter from '@/components/SportFilter.vue'
import SportProgress from '@/components/SportProgress.vue'
import { allRuns, allWorkouts, formatDate, isoDay, profile } from '@/domain/app-data'
import { steadyFilter, summary } from '@/domain/progress'
import { hasDistance, isSport, SPORTS, type SportKind } from '@/domain/sport'
import { Store, track } from '@/domain/storage'
import { formatDistance, formatDuration, findPreset } from '@/domain/workout'
import { formatPace, predictTime } from '@/domain/zones'

/** "Progressie", per sport. Running: records, pace at equal heart rate and predicted 5 km. */
const asked = useRoute().query.sport
const sport = ref<SportKind | null>(isSport(asked) ? asked : null)
const year = isoDay().slice(0, 4)
const sports = computed(() => {
  track()
  const all = allWorkouts()
  return SPORTS.filter((kind) => kind === 'run' || all.some((workout) => workout.sport === kind))
})
const shown = computed<SportKind>(() => sport.value ?? 'run')
watch(shown, (kind) => (sport.value = kind), { immediate: true })
/** The big number behind the athlete: predicted 5 km for running, otherwise what you did this year. */
const headline = computed(() => {
  track()
  if (shown.value === 'run') return data.value.sum.prediction?.time ? formatDuration(data.value.sum.prediction.time) : ''
  const own = allWorkouts().filter((workout) => workout.sport === shown.value && isoDay(new Date(workout.startedAt)).startsWith(year))
  const km = Math.round(own.reduce((total, workout) => total + (workout.distance ?? 0), 0) / 1000)
  if (hasDistance(shown.value) && km >= 1) return `${String(km)} km`
  return own.length > 0 ? `${String(own.length)} keer` : ''
})

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const monthLabel = (key: string): string => MONTHS[Number(key.slice(5)) - 1] ?? ''

const data = computed(() => {
  track()
  const athlete = profile()
  const sum = summary(allRuns(), { profile: athlete, months: 6, isSteady: steadyFilter(Store.trainings.all(), findPreset) })
  const firstMonth = sum.trend.series.find((entry) => entry.pace !== null)?.month ?? ''
  return { athlete, sum, firstMonth }
})

const sourceText = computed(() => {
  const prediction = data.value.sum.prediction
  if (!prediction) return ''
  if (prediction.source === 'profile') {
    return `op basis van je wedstrijdtijd uit je profiel (${formatDistance(prediction.race.meters)} in ${formatDuration(prediction.race.seconds)})`
  }
  const run = prediction.run
  return `op basis van ${run.stretch ? 'het snelste stuk van ' : ''}${run.name} op ${formatDate(run.startedAt)} (${formatDistance(Math.round(run.meters))} in ${formatDuration(run.seconds)})`
})
</script>

<template>
  <section class="big-gap">
    <PageHeader title="Progressie" />
    <SportFilter
      v-model="sport"
      :sports="sports"
    />
    <SportProgress
      v-if="shown !== 'run'"
      :sport="shown"
    />
    <template v-else>
    <section v-if="data.sum.counted === 0">
      <h2>Nog geen gegevens</h2>
      <p class="small">
        Koppel <RouterLink to="/settings/garmin">Garmin</RouterLink> of <RouterLink to="/settings/strava">Strava</RouterLink>, of <RouterLink to="/log/new">voeg een training toe</RouterLink> met afstand en hartslag.
      </p>
    </section>
    <section>
      <p
        v-if="data.sum.prediction"
        class="figure"
      >
        <strong>{{ headline }}</strong> voorspeld op 5 km
      </p>
      <HintText v-if="data.sum.prediction">
        VDOT {{ String(data.sum.prediction.vdot).replace('.', ',') }}, {{ sourceText }}. Op 10 km: {{ formatDuration(predictTime(data.sum.prediction.vdot, 10000) ?? 0) }}.
      </HintText>
      <HintText v-else>
        Nog geen loopje met afstand in de laatste 12 weken, en geen wedstrijdtijd bij Coach.
      </HintText>
      <LineChart
        :points="data.sum.vdotTrend.map((entry) => ({ month: entry.month, value: entry.time5k }))"
        :format="formatDuration"
        invert
        label="Voorspelde 5 km-tijd per maand"
      />
    </section>
    <section>
      <h2>Persoonlijke records</h2>
      <template v-if="data.sum.records.length">
        <ul class="records">
          <li
            v-for="record in data.sum.records"
            :key="record.meters"
          >
            <RouterLink
              class="rec-dist row-link"
              :to="`/analyse/${encodeURIComponent(record.run.id)}`"
              :aria-label="`${record.label}: ${record.run.name}`"
            >
              {{ record.label }}
            </RouterLink>
            <span class="rec-time">{{ record.exact ? '' : 'max. ' }}{{ formatDuration(record.time) }}<template v-if="record.recent">{{ ' ' }}<ChipTag class="new-chip">nieuw</ChipTag></template></span>
            <HintText as="span">{{ formatPace(record.pace) }} /km, {{ formatDate(record.run.startedAt) }}<template v-if="!record.exact">, uit {{ formatDistance(Math.round(record.run.meters ?? 0)) }}</template></HintText>
          </li>
        </ul>
        <HintText v-if="data.sum.records.some((record) => !record.exact)">
          Max. is het gemiddelde van een langere loop: zo snel was je minstens.
        </HintText>
      </template>
      <p
        v-else
        class="muted small"
      >
        Nog geen loopjes van minstens 1 km met afstand.
      </p>
    </section>
    <section>
      <h2>Tempo bij {{ data.sum.trend.refHr }} bpm</h2>
      <HintText>
        Je tempo bij een vaste hartslag, uit rustige loopjes. Omhoog is fitter.{{ data.athlete.maxHr ? '' : ' Vul bij Coach je max- en rusthartslag in voor een eigen waarde.' }}
      </HintText>
      <LineChart
        v-if="data.sum.withHr"
        :points="data.sum.trend.series.map((entry) => ({ month: entry.month, value: entry.pace }))"
        :format="formatPace"
        invert
        :label="`Tempo bij ${data.sum.trend.refHr} bpm per maand`"
      />
      <p
        v-else
        class="muted small"
      >
        Nog geen loopjes met gemiddelde hartslag.
      </p>
      <template v-if="data.sum.trend.change !== null">
        <p
          v-if="data.sum.trend.change < 0"
          class="good small"
        >
          {{ Math.abs(data.sum.trend.change) }} s/km sneller bij dezelfde hartslag dan in {{ monthLabel(data.firstMonth) }}.
        </p>
        <p
          v-else-if="data.sum.trend.change > 0"
          class="muted small"
        >
          {{ data.sum.trend.change }} s/km trager bij dezelfde hartslag dan in {{ monthLabel(data.firstMonth) }}. Vaak tijdelijk: warm weer, vermoeidheid of een drukke week.
        </p>
        <p
          v-else
          class="muted small"
        >
          Gelijk gebleven.
        </p>
      </template>
    </section>
    </template>
  </section>
</template>
