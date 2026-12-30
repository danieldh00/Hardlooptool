<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import { messageOf } from '@/api/errors'
import { fetchGarminDays, fetchGarminStatus, syncGarmin, type GarminDays, type GarminStatus } from '@/api/garmin'
import ConnectionState from '@/components/ConnectionState.vue'
import DayChart from '@/components/DayChart.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import StatTile from '@/components/ui/StatTile.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { allRuns, profile } from '@/domain/app-data'
import { average, buildSeries, latest, vo2maxText } from '@/domain/garmin'
import { prediction } from '@/domain/progress'
import { track } from '@/domain/storage'

/** "Garmin": sleep, HRV, resting heart rate, stress and Body Battery per day, from the Garmin Personal API. */
const status = ref<GarminStatus | null>(null)
const data = ref<GarminDays | null>(null)
const failed = ref(false)
const busy = ref(false)
const range = ref('30')

function today(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date())
}

function daysAgo(count: number): string {
  const base = Date.parse(`${today()}T00:00:00Z`)
  return new Date(base - count * 86_400_000).toISOString().slice(0, 10)
}

async function load(): Promise<void> {
  try {
    status.value = await fetchGarminStatus()
    if (status.value.configured) data.value = await fetchGarminDays(daysAgo(Number(range.value) - 1), today())
    failed.value = false
  } catch {
    failed.value = true
  }
}
onMounted(() => void load())
watch(range, () => void load())

const count = (value: number, one: string, more: string): string => `${String(value)} ${value === 1 ? one : more}`

async function refresh(): Promise<void> {
  busy.value = true
  try {
    const result = await syncGarmin(Number(range.value))
    showToast(`Opgehaald: ${count(result.stored, 'dagmeting', 'dagmetingen')} en ${count(result.activities, 'training', 'trainingen')}`)
    if (result.activities > 0) void syncNow()
  } catch (error) {
    showToast(messageOf(error, 'Ophalen lukte niet'))
  } finally {
    // Also after a failure: one part can have succeeded.
    await load()
    busy.value = false
  }
}

const series = computed(() => (data.value ? buildSeries(data.value) : null))
const hasData = computed(() => {
  const s = series.value
  return s !== null && [s.restingHr, s.hrv, s.sleepHours, s.stress, s.batteryHigh].some((points) => points.some((point) => point.value !== null))
})
const vo2max = computed(() => {
  track()
  const value = series.value ? latest(series.value.vo2max) : null
  const runs = allRuns()
  return value === null ? '' : vo2maxText(value, runs, prediction(runs, { profile: profile() })?.time ?? null)
})
const stageMax = computed(() => Math.max(1, ...(series.value?.stages.map((stage) => stage.deep + stage.rem + stage.light + stage.awake) ?? [1])))
const fmt = (value: number | null, unit = ''): string => (value === null ? '–' : `${String(value).replace('.', ',')}${unit}`)
</script>

<template>
  <section>
    <PageHeader
      title="Garmin"
      back="Meer"
    >
      <AppButton
        size="small"
        to="/settings/garmin"
      >
        Instellingen
      </AppButton>
    </PageHeader>
    <HintText v-if="failed">
      Gegevens niet beschikbaar (offline?).
    </HintText>
    <AppCard v-else-if="status && !status.configured">
      <h3>Nog niet gekoppeld</h3>
      <p class="small">
        Vul in Instellingen je persoonlijke Garmin API-sleutel in om je trainingen, slaap, HRV, stress en Body Battery te zien.
      </p>
      <AppButton to="/settings/garmin">
        Garmin koppelen
      </AppButton>
    </AppCard>
    <template v-else-if="status && series">
      <div class="period">
        <div
          class="sport-filter"
          role="group"
          aria-label="Periode"
        >
          <button
            v-for="option in ['7', '30', '90']"
            :key="option"
            type="button"
            :aria-pressed="range === option"
            @click="range = option"
          >
            {{ option }} dagen
          </button>
        </div>
        <AppButton
          size="small"
          :disabled="busy"
          @click="refresh"
        >
          Nu ophalen
        </AppButton>
      </div>
      <ConnectionState
        v-if="status.lastError"
        :last-error="status.lastError"
      />
      <AppCard v-if="!hasData">
        <h3>Nog geen gegevens</h3>
        <p class="small">
          Druk op Nu ophalen. Zonder horloge dat slaap en hartslag meet blijft dit leeg.
        </p>
      </AppCard>
      <template v-else>
        <div class="garmin-tiles">
          <StatTile
            :value="fmt(latest(series.restingHr))"
            unit=" bpm"
            label="Rusthartslag"
          />
          <StatTile
            :value="fmt(latest(series.hrv))"
            unit=" ms"
            label="HRV afgelopen nacht"
          />
          <StatTile
            :value="fmt(average(series.sleepHours))"
            unit=" u"
            label="Slaap, gemiddeld"
          />
          <StatTile
            :value="fmt(latest(series.batteryHigh))"
            label="Body Battery, hoogste"
          />
          <StatTile
            v-if="latest(series.vo2max) !== null"
            :value="fmt(latest(series.vo2max))"
            label="VO2max, schatting"
          />
        </div>
        <AppCard>
          <h3>Rusthartslag</h3>
          <DayChart
            :lines="[{ label: 'Rusthartslag', points: series.restingHr }]"
            label="Rusthartslag per dag"
          />
        </AppCard>
        <AppCard>
          <h3>HRV</h3>
          <DayChart
            :lines="[{ label: 'HRV', points: series.hrv }]"
            :band="series.hrvBaseline"
            label="HRV per nacht met je basislijn"
          />
          <HintText v-if="series.hrvBaseline">
            Gekleurde band: je eigen basislijn volgens Garmin.
          </HintText>
        </AppCard>
        <AppCard>
          <h3>Slaap</h3>
          <DayChart
            :lines="[{ label: 'Slaapduur', points: series.sleepHours }, { label: 'Nodig', points: series.sleepNeed, tone: 'alt' }]"
            unit=" u"
            label="Slaapduur per nacht"
          />
          <HintText v-if="latest(series.sleepNeed) !== null">
            Grijs: hoeveel slaap je volgens Garmin nodig had.
          </HintText>
          <template v-if="series.stages.length">
            <svg
              class="chart stages"
              :viewBox="`0 0 ${String(series.stages.length * 10)} 60`"
              preserveAspectRatio="none"
              role="img"
              aria-label="Slaapfases per nacht: diep, REM, licht en wakker"
            >
              <g
                v-for="(stage, index) in series.stages"
                :key="stage.day"
              >
                <rect
                  class="deep"
                  :x="index * 10 + 1"
                  :y="60 - ((stage.deep + stage.rem + stage.light + stage.awake) / stageMax) * 60"
                  width="8"
                  :height="(stage.deep / stageMax) * 60"
                />
                <rect
                  class="rem"
                  :x="index * 10 + 1"
                  :y="60 - ((stage.rem + stage.light + stage.awake) / stageMax) * 60"
                  width="8"
                  :height="(stage.rem / stageMax) * 60"
                />
                <rect
                  class="light"
                  :x="index * 10 + 1"
                  :y="60 - ((stage.light + stage.awake) / stageMax) * 60"
                  width="8"
                  :height="(stage.light / stageMax) * 60"
                />
              </g>
            </svg>
            <HintText>Per nacht: onderaan licht, daarboven REM, bovenaan diep.</HintText>
          </template>
          <DayChart
            :lines="[{ label: 'Slaapscore', points: series.sleepScore }]"
            label="Slaapscore per nacht"
          />
        </AppCard>
        <AppCard v-if="latest(series.breathing) !== null">
          <h3>Ademhaling in je slaap</h3>
          <DayChart
            :lines="[{ label: 'Ademhalingen per minuut', points: series.breathing }]"
            label="Ademhalingen per minuut in je slaap, per nacht"
          />
          <HintText>Per minuut. Een paar nachten duidelijk hoger dan normaal kan betekenen dat je ziek wordt.</HintText>
        </AppCard>
        <AppCard v-if="latest(series.vo2max) !== null">
          <h3>VO2max</h3>
          <DayChart
            :lines="[{ label: 'VO2max', points: series.vo2max }]"
            label="VO2max per dag"
          />
          <HintText>{{ vo2max }} Hoger is fitter; kijk naar maanden, niet naar dagen.</HintText>
        </AppCard>
        <AppCard>
          <h3>Stress</h3>
          <DayChart
            :lines="[{ label: 'Gemiddelde stress', points: series.stress }]"
            label="Gemiddelde stress per dag"
          />
        </AppCard>
        <AppCard>
          <h3>Body Battery</h3>
          <DayChart
            :lines="[{ label: 'Hoogste', points: series.batteryHigh }, { label: 'Laagste', points: series.batteryLow, tone: 'alt' }]"
            label="Body Battery per dag: hoogste en laagste waarde"
          />
          <HintText>Lijn: hoogste waarde van de dag. Grijs: laagste.</HintText>
        </AppCard>
      </template>
    </template>
    <HintText v-else>
      Gegevens ophalen…
    </HintText>
  </section>
</template>

<style scoped>
.garmin-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  margin: 12px 0;
}

.stages {
  height: 60px;
}

.stages .deep {
  fill: #2f6f9e;
}

.stages .rem {
  fill: #4fa58f;
}

.stages .light {
  fill: #7fc0c7;
}
</style>
