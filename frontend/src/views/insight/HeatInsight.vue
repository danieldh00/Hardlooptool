<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import ChoiceRow from '@/components/ChoiceRow.vue'
import SportFilter from '@/components/SportFilter.vue'
import { loadTracks, tracked, tracksOnline } from '@/composables/useTracks'
import { SPORTS, type SportKind } from '@/domain/sport'
import HeatMap from '@/views/insight/HeatMap.vue'
import TracksState from '@/views/insight/TracksState.vue'

/** The personal heat map: every recorded road, per sport and year. */
onMounted(loadTracks)

const sport = ref<SportKind | null>(null)
const year = ref('')
const sports = computed(() => SPORTS.filter((kind) => tracked.value.some(({ session }) => session.sport === kind)))
const years = computed(() => [{ value: '', label: 'Altijd' }, ...[...new Set(tracked.value.map(({ session }) => session.day.slice(0, 4)))].sort().reverse().map((value) => ({ value, label: value }))])
const chosen = computed(() => tracked.value.filter(({ session }) => (sport.value === null || session.sport === sport.value) && session.day.startsWith(year.value)))
const lines = computed(() => chosen.value.map(({ line }) => line))
const km = computed(() => Math.round(chosen.value.reduce((sum, { session }) => sum + session.km, 0)).toLocaleString('nl-NL'))

/** The area where most trainings start; a holiday run elsewhere is a matter of zooming out. */
const fit = computed(() => {
  const starts = tracked.value.map(({ line }) => ({ lat: line.lat[0] ?? 0, lon: line.lon[0] ?? 0 }))
  if (starts.length === 0) return []
  const middle = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1] ?? 0
  const home = { lat: middle(starts.map((point) => point.lat)), lon: middle(starts.map((point) => point.lon)) }
  return [{ lat: home.lat + 0.035, lon: home.lon - 0.045 }, { lat: home.lat - 0.035, lon: home.lon + 0.045 }]
})
</script>

<template>
  <div>
    <TracksState v-if="tracked.length === 0" />
    <template v-else>
      <SportFilter
        v-model="sport"
        :sports="sports"
        all
      />
      <HeatMap
        :lines="lines"
        :fit="fit"
      />
      <ChoiceRow
        v-if="years.length > 2"
        v-model="year"
        :options="years"
        label="Jaar"
      />
      <p>
        {{ chosen.length }} {{ chosen.length === 1 ? 'training' : 'trainingen' }} met GPS, samen {{ km }} km. Hoe vaker je ergens was, hoe lichter de lijn.
      </p>
      <p
        v-if="!tracksOnline"
        class="muted"
      >
        Geen verbinding: dit zijn de trainingen die al op dit toestel staan.
      </p>
    </template>
  </div>
</template>
