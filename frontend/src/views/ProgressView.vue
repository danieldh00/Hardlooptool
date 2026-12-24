<script setup lang="ts">
import PageHeader from '@/components/ui/PageHeader.vue'
import ChipTag from '@/components/ui/ChipTag.vue'
import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import LineChart from '@/components/LineChart.vue'
import SportFilter from '@/components/SportFilter.vue'
import SportProgress from '@/components/SportProgress.vue'
import { allRuns, allWorkouts, formatDate, isoDay, profile } from '@/domain/app-data'
import { steadyFilter, summary } from '@/domain/progress'
import { hasDistance, isSport, SPORTS, type SportKind } from '@/domain/sport'
import { Store, track } from '@/domain/storage'
import { formatDistance, formatDuration, findPreset } from '@/domain/workout'
import { formatPace, predictTime } from '@/domain/zones'
import SceneStage from '@/studio/SceneStage.vue'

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
  return `op basis van ${run.name} op ${formatDate(run.startedAt)} (${formatDistance(Math.round(run.meters))} in ${formatDuration(run.seconds)})`
})
</script>

<template>
  <section>
    <PageHeader title="Progressie">
      <AppButton
        size="small"
        to="/garmin"
      >
        Garmin
      </AppButton>
      <AppButton
        size="small"
        to="/history"
      >
        Geschiedenis
      </AppButton>
    </PageHeader>
    <SceneStage
      v-if="headline"
      :key="shown"
      class="start-scene progress-scene"
      :sport="shown"
      :title="headline"
      :effort="0.45"
    />
    <SportFilter
      v-model="sport"
      :sports="sports"
    />
    <SportProgress
      v-if="shown !== 'run'"
      :sport="shown"
    />
    <template v-else>
    <AppCard
      v-if="data.sum.counted === 0"
     
    >
      <h3>Nog geen gegevens</h3>
      <p class="small">
        Vul bij een loopje de <strong>afstand</strong> en je <strong>gemiddelde hartslag</strong> in (potlood in de geschiedenis, of direct na het lopen). Staat het niet in de app, voeg het dan toe met <RouterLink to="/log/new">+ Training</RouterLink>.
      </p>
      <HintText>
        Zodra er een automatische koppeling met je horloge is, komen deze gegevens vanzelf binnen.
      </HintText>
    </AppCard>
    <AppCard class="prediction">
      <h3>Voorspelde 5 km</h3>
      <template v-if="data.sum.prediction">
        <p class="big-total">
          {{ formatDuration(data.sum.prediction.time ?? 0) }}
        </p>
        <HintText>
          VDOT {{ String(data.sum.prediction.vdot).replace('.', ',') }}, {{ sourceText }}. 10 km: {{ formatDuration(predictTime(data.sum.prediction.vdot, 10000) ?? 0) }}.
        </HintText>
        <p
          v-if="data.sum.prediction.source === 'run'"
          class="muted small"
        >
          Een training is geen wedstrijd: de echte 5 km-tijd ligt meestal iets sneller.
        </p>
      </template>
      <p
        v-else
        class="muted small"
      >
        Nog geen loopje met afstand in de laatste 12 weken, en geen wedstrijdtijd in je profiel (Coach).
      </p>
      <LineChart
        :points="data.sum.vdotTrend.map((entry) => ({ month: entry.month, value: entry.time5k }))"
        :format="formatDuration"
        invert
        label="Voorspelde 5 km-tijd per maand"
      />
    </AppCard>
    <AppCard>
      <h3>Persoonlijke records</h3>
      <template v-if="data.sum.records.length">
        <ul class="records">
          <li
            v-for="record in data.sum.records"
            :key="record.meters"
          >
            <span class="rec-dist">{{ record.label }}</span>
            <span class="rec-time">{{ record.exact ? '' : '≤ ' }}{{ formatDuration(record.time) }}<template v-if="record.recent">{{ ' ' }}<ChipTag class="new-chip">nieuw</ChipTag></template></span>
            <HintText as="span">{{ formatPace(record.pace) }} /km · {{ formatDate(record.run.startedAt) }}<template v-if="!record.exact"> · uit {{ formatDistance(Math.round(record.run.meters ?? 0)) }}</template></HintText>
          </li>
        </ul>
        <HintText>
          ≤ = snelste gemiddelde tempo over een langere loop; je liep die afstand dus minstens zo snel.
        </HintText>
      </template>
      <p
        v-else
        class="muted small"
      >
        Nog geen loopjes van minstens 1 km met afstand.
      </p>
    </AppCard>
    <AppCard>
      <h3>Tempo bij {{ data.sum.trend.refHr }} bpm</h3>
      <HintText>
        Je tempo omgerekend naar dezelfde hartslag ({{ data.athlete.maxHr ? '70% van je hartslagreserve' : 'stel je max- en rusthartslag in bij Coach voor een persoonlijke waarde' }}). Gaat de lijn omhoog, dan loop je sneller bij dezelfde inspanning. Alleen rustige, gelijkmatige loopjes tellen mee.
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
          ↗ {{ Math.abs(data.sum.trend.change) }} s/km sneller bij dezelfde hartslag dan in {{ monthLabel(data.firstMonth) }}.
        </p>
        <p
          v-else-if="data.sum.trend.change > 0"
          class="muted small"
        >
          ↘ {{ data.sum.trend.change }} s/km trager bij dezelfde hartslag dan in {{ monthLabel(data.firstMonth) }}. Vaak tijdelijk: warm weer, vermoeidheid of een drukke week.
        </p>
        <p
          v-else
          class="muted small"
        >
          Gelijk gebleven.
        </p>
      </template>
    </AppCard>
    </template>
  </section>
</template>
