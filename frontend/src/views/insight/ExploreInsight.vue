<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'

import ChoiceRow from '@/components/ChoiceRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import { home, loadTracks, onFoot } from '@/composables/useTracks'
import { homeWays } from '@/composables/useWays'
import { exploreArea, foundBy, type Stretch, walkedGround } from '@/domain/explore'
import { circleBounds, type LatLon, type Way } from '@/domain/routeplan'
import { reducedMotion } from '@/studio/scene'
import { type Ground, type Paint, traceLine } from '@/views/insight/ground'
import GroundMap from '@/views/insight/GroundMap.vue'
import TracksState from '@/views/insight/TracksState.vue'

/** Every path around home: walked ones light up, new ones stay dim. The slider goes back to when you knew less of it. */
const WIDEST = 6000
const radii = [2, 4, 6].map((km) => ({ value: km * 1000, label: `${String(km)} km` }))
const radius = ref(4000)

const world = shallowRef<{ center: LatLon; ways: Way[] } | null>(null)
const status = ref('')
const failed = ref(false)
async function load(): Promise<void> {
  failed.value = false
  await loadTracks()
  if (!home.value) return
  status.value = 'De paden rond je huis worden opgehaald. De eerste keer duurt dat even.'
  try {
    world.value = await homeWays(home.value, WIDEST, (text) => { status.value = text })
    failed.value = world.value.ways.length === 0
  } catch {
    failed.value = true
  }
}
onMounted(load)

const ground = computed(() => world.value && walkedGround(onFoot.value.map(({ line }) => line), world.value.center, WIDEST))
const area = computed(() => (world.value && ground.value && !failed.value ? exploreArea(world.value.ways, ground.value, radius.value) : null))
const fit = computed(() => (world.value ? circleBounds(world.value.center, radius.value * 0.9) : []))

/** The trainings that brought you somewhere new, oldest first, with how much you knew after each. */
const finds = computed(() => {
  if (!area.value) return []
  let known = 0
  return [...foundBy(area.value)].sort(([a], [b]) => a - b).flatMap(([by, metres]) => {
    const session = onFoot.value[by]?.session
    known += metres
    return session ? [{ by, metres, known, session }] : []
  })
})
/** How many of those are on the map. */
const step = ref(0)
const now = computed(() => finds.value[step.value - 1])
const share = computed(() => (area.value?.total ? Math.round(((now.value?.known ?? 0) / area.value.total) * 100) : 0))

// ---- the map ----
const map = useTemplateRef('map')
const NEW = '#eafff0'
const KNOWN = '#4fdc86'
function stroke(context: CanvasRenderingContext2D, view: Ground, list: Stretch[], color: string, width: number): void {
  context.strokeStyle = color
  context.lineWidth = width
  context.beginPath()
  for (const { points } of list) traceLine(context, view, points.length, (i) => points[i] ?? { lat: 0, lon: 0 })
  context.stroke()
}
const wide = (zoom: number): number => (zoom >= 15 ? 4.5 : zoom >= 13 ? 3 : 2)
function light(context: CanvasRenderingContext2D, view: Ground, list: Stretch[], color: string): void {
  stroke(context, view, list, 'rgb(79 220 134 / .22)', wide(view.zoom) * 2.6)
  stroke(context, view, list, color, wide(view.zoom))
}
const between = (after: number, until: number): Stretch[] => area.value?.known.filter(({ by }) => by > after && by <= until) ?? []
const numberAt = (index: number): number => finds.value[index - 1]?.by ?? -1

const paint = computed<Paint>(() => {
  const all = area.value ? [...area.value.fresh, ...area.value.known] : []
  return (context, view) => {
    stroke(context, view, all, 'rgb(158 190 226 / .6)', wide(view.zoom) / 2)
    light(context, view, between(-1, numberAt(step.value - 1)), KNOWN)
    light(context, view, between(numberAt(step.value - 1), numberAt(step.value)), NEW)
  }
})
watch(finds, (list) => {
  stop()
  step.value = list.length
}, { flush: 'sync' })
watch(step, (next, last) => {
  if (next < last) {
    map.value?.redraw()
    return
  }
  map.value?.add((context, view) => {
    light(context, view, between(numberAt(last - 1), numberAt(next - 1)), KNOWN)
    light(context, view, between(numberAt(next - 1), numberAt(next)), NEW)
  })
}, { flush: 'post' })

// ---- playing ----
const PLAY_MS = 9000
const playing = ref(false)
const still = reducedMotion()
let frame = 0
function stop(): void {
  playing.value = false
  cancelAnimationFrame(frame)
}
function play(): void {
  if (playing.value) {
    stop()
    return
  }
  playing.value = true
  step.value = 0
  let began = 0
  const total = finds.value.length
  const tick = (time: number): void => {
    began ||= time
    step.value = Math.min(total, Math.floor(((time - began) / Math.min(PLAY_MS, total * 400)) * total))
    if (step.value < total) frame = requestAnimationFrame(tick)
    else playing.value = false
  }
  frame = requestAnimationFrame(tick)
}
onBeforeUnmount(stop)

// ---- words ----
const km = (metres: number): string => (metres / 1000).toLocaleString('nl-NL', { maximumFractionDigits: metres < 10_000 ? 1 : 0 })
const date = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
const latest = computed(() => finds.value.filter(({ metres }) => metres >= 200).slice(-5).reverse())
</script>

<template>
  <div>
    <TracksState v-if="onFoot.length === 0" />
    <template v-else-if="failed">
      <p>De paden ophalen lukte niet.</p>
      <AppButton @click="load">
        Opnieuw proberen
      </AppButton>
    </template>
    <p
      v-else-if="!area"
      class="muted"
      aria-live="polite"
    >
      {{ status }}
    </p>
    <template v-else>
      <p class="known">
        <b>{{ share }}%</b>
        <span>van alle paden binnen {{ radius / 1000 }} km ken je: {{ km(now?.known ?? 0) }} van de {{ km(area.total) }} km.</span>
      </p>
      <ChoiceRow
        v-model="radius"
        :options="radii"
        label="Afstand vanaf huis"
      />
      <GroundMap
        ref="map"
        class="land"
        :paint="paint"
        :fit="fit"
      />
      <ul class="route-legend">
        <li><i :style="{ background: KNOWN }" />Gelopen</li>
        <li><i class="last" />Laatste ontdekking</li>
        <li><i class="new" />Nog nieuw</li>
      </ul>
      <div
        v-if="finds.length > 1"
        class="time"
      >
        <label>
          <span>{{ now ? `Tot en met ${date(now.session.day)}` : 'Voor je eerste training' }}</span>
          <input
            v-model.number="step"
            type="range"
            min="0"
            :max="finds.length"
            step="1"
            :aria-valuetext="now ? date(now.session.day) : 'begin'"
            @pointerdown="stop"
          >
        </label>
        <button
          v-if="!still"
          type="button"
          class="quiet"
          @click="play"
        >
          {{ playing ? 'Stop' : 'Afspelen' }}
        </button>
      </div>
      <AppButton
        variant="primary"
        class="wide-btn"
        to="/route?nieuw=1"
      >
        Maak een route langs nieuwe paden
      </AppButton>
      <template v-if="latest.length">
        <h2>Laatst ontdekt</h2>
        <ul class="finds">
          <li
            v-for="find in latest"
            :key="find.by"
          >
            <RouterLink :to="`/analyse/${encodeURIComponent(find.session.id)}`">
              <span>{{ find.session.name }}<small>{{ date(find.session.day) }}</small></span>
              <b>{{ km(find.metres) }} km nieuw</b>
            </RouterLink>
          </li>
        </ul>
      </template>
      <HintText>
        Hardlopen, wandelen en hiken tellen mee. Hoofdwegen, opritten en wegen die niet voor iedereen open zijn tellen niet mee. De paden komen uit OpenStreetMap.
      </HintText>
    </template>
  </div>
</template>

<style scoped>
.known { display: grid; grid-template-columns: auto 1fr; gap: 14px; align-items: center; margin: 0 0 16px; }
.known b { font-stretch: var(--narrow); font-weight: 700; font-size: 3.4rem; line-height: .9; font-variant-numeric: tabular-nums; }
.land { height: min(50vh, 620px); }
.route-legend { margin-bottom: 8px; }
i.last { background: #eafff0; box-shadow: 0 0 0 1px #4fdc86; }
i.new { height: 2px; background: #9ebee2; }
.time { display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: end; margin-bottom: 16px; }
.time input { display: block; width: 100%; height: 44px; margin: 0; accent-color: var(--accent); }
.finds { margin: 0 0 16px; padding: 0; list-style: none; }
.finds li { border-bottom: 1px solid var(--line); }
.finds a { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 14px 0; color: var(--text); text-decoration: none; }
.finds b { white-space: nowrap; font-stretch: var(--narrow); font-weight: 640; font-size: 1.2rem; }
small { display: block; color: var(--muted); font-size: .92rem; }
</style>
