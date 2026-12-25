<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'

import { online, syncNow } from '@/composables/useAppState'
import { currentDay } from '@/composables/useDay'
import { formatDay, profile, saveProfile } from '@/domain/app-data'
import { journeyProgress, trips, weeklyPace } from '@/domain/journey'
import type { SportKind } from '@/domain/sport'
import { Store, track } from '@/domain/storage'
import type { JourneyGoal } from '@/domain/types'
import ElevationTrack from '@/journey/ElevationTrack.vue'
import JourneyChooser from '@/journey/JourneyChooser.vue'
import JourneyMap from '@/journey/JourneyMap.vue'
import { along, loadLine, ROUTES, type JourneyLine, type JourneyRoute } from '@/journey/routes'

/** "Jaar": the year goal is a real route somewhere on earth; every kilometre you train moves you along it. */
const today = currentDay
const goal = computed(() => {
  track()
  return profile().journey ?? null
})
const route = computed(() => ROUTES.find((item) => item.id === goal.value?.route))
const choosing = ref(false)
const picking = computed(() => choosing.value || !route.value)
const line = shallowRef<{ route: JourneyRoute; points: JourneyLine } | null>(null)
const broken = ref(false)
const landed = ref(false)
const contexts = ref(0)
const at = ref(0)
const map = useTemplateRef('map')

const tripsOf = (sports: SportKind[]) => trips(Store.history.all(), Store.activities.all(), sports)
const pace = (sports: SportKind[]): number => weeklyPace(tripsOf(sports), today.value)
const progress = computed(() => {
  track()
  return goal.value && route.value ? journeyProgress(tripsOf(goal.value.sports), goal.value, route.value.km, today.value) : null
})
const now = computed(() => Math.min(1, (progress.value?.km ?? 0) / (route.value?.km ?? 1)))
const from = computed(() => Math.min(now.value, (progress.value?.before ?? 0) / (route.value?.km ?? 1)))
const away = computed(() => Math.abs(at.value - now.value) * (route.value?.km ?? 0) > 0.6)

const whole = (km: number): string => Math.round(km).toLocaleString('nl-NL')
const fine = (km: number): string => km.toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const shownKm = computed(() => whole(at.value * (route.value?.km ?? 0)))

const where = computed(() => {
  const item = route.value
  if (!item || !line.value) return ''
  const next = item.places.find(([f]) => f > at.value + 0.001)
  const passed = [...item.places].reverse().find(([f]) => f <= at.value + 0.001)
  if (at.value > 0.9995) return 'Aangekomen'
  if (next) return `Nog ${whole((next[0] - at.value) * item.km)} km tot ${next[1]}`
  return passed && at.value - passed[0] < 0.1 && passed[0] > 0 ? `Voorbij ${passed[1]}` : `Nog ${whole((1 - at.value) * item.km)} km te gaan`
})
const height = computed(() => (line.value ? Math.round(along(line.value.points.h, at.value)) : 0))
const story = computed(() => {
  const state = progress.value
  if (!state || !route.value) return ''
  if (state.finished && state.arrival) return `Gehaald op ${longDay(state.arrival)}.`
  if (!state.last) return `Je staat aan de start. Je eerste training telt vanaf ${longDay(goal.value?.start ?? today.value)}.`
  const last = `Je laatste training bracht je ${fine(state.last.km)} km verder (${formatDay(state.last.day)}).`
  return state.arrival ? `${last} In dit tempo kom je aan op ${longDay(state.arrival)}.` : last
})
function longDay(iso: string): string {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: iso.startsWith(today.value.slice(0, 4)) ? undefined : 'numeric' })
}

async function load(): Promise<void> {
  const item = route.value
  broken.value = false
  landed.value = false
  if (!item) return
  try {
    const points = await loadLine(item.id)
    if (goal.value?.route !== item.id) return
    at.value = from.value
    line.value = { route: item, points }
  } catch {
    broken.value = true
  }
}
watch(() => route.value?.id, load, { immediate: true })

function choose(next: JourneyGoal): void {
  saveProfile({ journey: next })
  choosing.value = false
  landed.value = false
  void syncNow()
}
function travel(f: number): void {
  map.value?.goTo(f)
}
</script>

<template>
  <JourneyChooser
    v-if="picking"
    :key="`choose-${contexts}`"
    :current="route && goal ? goal : null"
    :today="today"
    :pace="pace"
    @choose="choose"
    @close="choosing = false"
    @lost="contexts += 1"
  />
  <div
    v-else-if="route"
    class="journey"
  >
    <JourneyMap
      v-if="line && line.route.id === route.id"
      :key="`map-${contexts}`"
      ref="map"
      :route="line.route"
      :line="line.points"
      :now="now"
      :from="from"
      @at="at = $event"
      @ready="landed = true"
      @lost="contexts += 1"
    />
    <div :class="['journey-veil', { open: landed }]" />
    <header class="journey-head">
      <h1>{{ route.name }}</h1>
      <p>
        <strong>{{ shownKm }}</strong>
        <span>van {{ whole(route.km) }} km<small>{{ height > 0 ? `op ${whole(height)} m hoogte` : 'op zeeniveau' }}</small></span>
      </p>
    </header>
    <div class="journey-panel">
      <p class="journey-where">
        {{ broken ? 'De route kon niet worden geladen.' : where }}
      </p>
      <ElevationTrack
        v-if="line"
        :route="line.route"
        :line="line.points"
        :now="now"
        :at="at"
        @travel="travel"
      />
      <p class="journey-hint">
        {{ online ? story : 'Geen verbinding: het landschap verschijnt zodra je weer online bent.' }}
      </p>
      <div class="journey-actions">
        <button
          v-if="broken"
          type="button"
          class="today-go"
          @click="load"
        >
          Opnieuw proberen
        </button>
        <button
          v-else-if="away"
          type="button"
          class="today-go"
          @click="travel(now)"
        >
          Naar mijn plek
        </button>
        <button
          v-else
          type="button"
          class="today-go"
          :disabled="now * route.km < 0.5"
          @click="map?.fly()"
        >
          Vlieg mijn route
        </button>
        <button
          type="button"
          class="journey-other"
          @click="choosing = true"
        >
          Andere route
        </button>
      </div>
      <small>Beeld: <a
        href="https://s2maps.eu"
        target="_blank"
        rel="noopener"
      >Sentinel-2 cloudless</a> door EOX (Copernicus 2016, CC BY 4.0). Route: OpenStreetMap. Hoogte: Mapzen.</small>
    </div>
  </div>
</template>
