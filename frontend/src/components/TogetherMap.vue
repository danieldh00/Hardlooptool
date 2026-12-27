<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { apartOf, apartText, metersApart, placeAt, type Located } from '@/domain/apart'
import type { LatLon, ViewState } from '@/domain/routeplan'
import { formatDuration } from '@/domain/workout'
import RouteMap from '@/views/route/RouteMap.vue'

/** Both routes on one map, where each of them was at the chosen moment and how far that was apart. */
const props = defineProps<{ people: [Located & { name: string }, Located & { name: string }]; zero: number; end: number }>()
/** Seconds on the shared clock. */
const at = defineModel<number>('at', { required: true })

/** Dark enough for the light map; the first line is wider, so both show where they ran the same way. */
const LINES = [{ color: '#1f6fb5', width: 10 }, { color: '#e4682d', width: 4 }] as const
const MAX_POINTS = 1500

const box = ref<HTMLElement | null>(null)
const width = ref(340)
const big = ref(false)
const view = ref<ViewState | null>(null)
const height = computed(() => (big.value ? Math.max(320, Math.round(window.innerHeight * 0.65)) : 300))

const parts = computed(() =>
  props.people.map(({ streams }, index) => {
    const track = streams.ll ?? []
    const step = Math.max(1, Math.ceil(track.length / MAX_POINTS))
    return { ...LINES[index === 0 ? 0 : 1], points: track.filter((_, i) => i % step === 0 || i === track.length - 1).map(([lat, lon]): LatLon => ({ lat, lon })) }
  }),
)
const route = computed(() => ({ points: parts.value.flatMap((part) => part.points), segments: [], doubled: [] }))
const runners = computed(() =>
  props.people.flatMap((person, index) => {
    const place = placeAt(person, props.zero, at.value)
    return place ? [{ lat: place[0], lon: place[1], color: LINES[index === 0 ? 0 : 1].color, text: person.name, above: index === 0 }] : []
  }),
)
const now = computed(() => metersApart(props.people[0], props.people[1], props.zero, at.value))
const apart = computed(() => apartOf(props.people[0], props.people[1], props.zero, props.end))

function measure(): void {
  width.value = box.value?.clientWidth || 340
}
onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => { window.removeEventListener('resize', measure) })
</script>

<template>
  <div ref="box">
    <p class="apart-now">
      <strong>{{ now === null ? 'Afstand onbekend' : apartText(now) }}</strong><span>op {{ formatDuration(Math.round(at)) }}</span>
    </p>
    <RouteMap
      v-model:view="view"
      :route="route"
      :width="width"
      :height="height"
      :big="big"
      :parts="parts"
      :runners="runners"
      data-layout-ignore
      @toggle-big="big = !big"
    />
    <p v-if="apart">
      {{ Math.round(apart.together * 100) }}% van de tijd liepen jullie bij elkaar.
      <template v-if="apartText(apart.furthest.meters) !== apartText(0)">
        Het verst was {{ apartText(apart.furthest.meters) }},
        <button
          type="button"
          @click="at = apart.furthest.t"
        >
          op {{ formatDuration(apart.furthest.t) }}
        </button>.
      </template>
    </p>
    <p class="muted small">
      Bij elkaar is minder dan 20 meter: GPS zit er bij ieder al snel zo'n tien meter naast.
    </p>
  </div>
</template>

<style scoped>
p { margin: 8px 0 0; }
.apart-now { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-variant-numeric: tabular-nums; }
.apart-now strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.6rem; line-height: 1.1; }
.apart-now span { color: var(--muted); }
button { min-height: 28px; padding: 0; border: 0; background: none; color: var(--accent); font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; }
</style>
