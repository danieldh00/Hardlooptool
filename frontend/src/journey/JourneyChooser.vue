<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'

import type { SportKind } from '@/domain/sport'
import type { JourneyGoal } from '@/domain/types'
import { runLoop } from '@/studio/scene'

import { clamp, lerp } from './gl'
import { DEFAULT_ROUTE, ROUTES, type JourneyRoute } from './routes'
import { createWorld, type World } from './world'

/** Choose a year goal: pick a length, and the earth turns to a real route of about that length. */
const props = defineProps<{ current: JourneyGoal | null; today: string; pace: (sports: SportKind[]) => number }>()
const emit = defineEmits<{ choose: [goal: JourneyGoal]; close: []; lost: [] }>()

const KINDS: { id: string; label: string; sports: SportKind[] }[] = [
  { id: 'walk', label: 'Wandelen', sports: ['walk', 'hike'] },
  { id: 'run', label: 'Hardlopen', sports: ['run'] },
  { id: 'ride', label: 'Fietsen', sports: ['ride'] },
]
const start = ROUTES.find((route) => route.id === (props.current?.route ?? DEFAULT_ROUTE)) ?? ROUTES[0]
const picked = ref<JourneyRoute | undefined>(start)
const wish = ref(start?.km ?? 750)
const kinds = reactive(new Set(KINDS.filter((kind) => props.current?.sports.some((sport) => kind.sports.includes(sport)) ?? kind.id !== 'ride').map((kind) => kind.id)))
const newYear = `${props.today.slice(0, 4)}-01-01`
const from = ref(props.current?.start ?? newYear)
const starts = computed(() => {
  const list = [
    { day: newYear, label: 'Sinds 1 januari' },
    { day: props.today, label: 'Vanaf vandaag' },
  ]
  const own = props.current?.start
  return own && !list.some((item) => item.day === own) ? [{ day: own, label: 'Houd startdag' }, ...list] : list
})

const sports = computed(() => KINDS.filter((kind) => kinds.has(kind.id)).flatMap((kind) => kind.sports))
const LOW = Math.log(30)
const HIGH = Math.log(4500)
const slider = computed({
  get: () => (Math.log(wish.value) - LOW) / (HIGH - LOW),
  set: (value: number) => {
    const km = Math.exp(LOW + value * (HIGH - LOW))
    wish.value = km < 200 ? Math.round(km) : Math.round(km / 10) * 10
  },
})
const matches = computed(() => {
  const onFoot = kinds.has('walk') || kinds.has('run')
  return ROUTES.filter((route) => (route.kind === 'foot' ? onFoot : kinds.has('ride')))
    .map((route) => ({ route, off: Math.abs(Math.log(route.km / wish.value)) }))
    .sort((a, b) => a.off - b.off || Number(b.route.id === DEFAULT_ROUTE) - Number(a.route.id === DEFAULT_ROUTE))
    .slice(0, 6)
    .map((item) => item.route)
})
watch(matches, (list) => {
  if (!list.some((route) => route.id === picked.value?.id) || (picked.value && Math.abs(Math.log(picked.value.km / wish.value)) > 0.05)) picked.value = list[0]
})
const duration = computed(() => {
  const perWeek = props.pace(sports.value)
  if (!picked.value || perWeek < 0.5) return ''
  const weeks = picked.value.km / perWeek
  const span = weeks < 9 ? `${Math.max(1, Math.round(weeks))} weken` : weeks < 100 ? `${Math.round(weeks / 4.35)} maanden` : `${Math.round(weeks / 52)} jaar`
  return `Met ${perWeek.toFixed(perWeek < 10 ? 1 : 0).replace('.', ',')} km per week duurt dit ${span.replace(/^1 weken/, '1 week')}.`
})
const number = (value: number): string => Math.round(value).toLocaleString('nl-NL')

function toggle(id: string): void {
  if (!kinds.has(id)) kinds.add(id)
  else if (kinds.size > 1) kinds.delete(id)
}

const root = useTemplateRef<HTMLElement>('root')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const cards = useTemplateRef<HTMLElement>('cards')
const leaving = ref(false)
let world: World | null = null
let stop: (() => void) | undefined
let longitude = -40
let latitude = 25
let distance = 6.5
let free = 0
let drag: { x: number; y: number } | null = null

/** Middle and size of the route in degrees, to turn and zoom the globe to it. */
const view = computed(() => {
  const globe = picked.value?.globe ?? [[5, 52]]
  const lon = globe.map((point) => point[0])
  const lat = globe.map((point) => point[1])
  const size = Math.max(Math.max(...lon) - Math.min(...lon), Math.max(...lat) - Math.min(...lat))
  return { lon: (Math.max(...lon) + Math.min(...lon)) / 2, lat: (Math.max(...lat) + Math.min(...lat)) / 2, distance: clamp(2.5 + size * 0.05, 2.55, 4) }
})
watch(
  picked,
  () => {
    free = 0
    cards.value?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  },
  { flush: 'post' },
)

function draw(dt: number, quality: number, still: boolean): void {
  const box = root.value
  if (!world || !box || box.clientWidth === 0) return
  const width = box.clientWidth
  const height = box.clientHeight
  world.resize(width, height, Math.min(window.devicePixelRatio || 1, 2) * quality)
  const near = (rate: number): number => (still ? 1 : 1 - Math.exp(-dt * rate))
  if (free <= 0) {
    let turn = (view.value.lon - longitude) % 360
    if (turn > 180) turn -= 360
    if (turn < -180) turn += 360
    longitude += turn * near(2.2)
    latitude = lerp(latitude, view.value.lat - 4, near(2.2))
    const fit = width > height ? 1 : 1.45
    distance = lerp(distance, leaving.value ? 1.12 : view.value.distance * fit + clamp(Math.abs(turn) / 60) * 1.4, near(leaving.value ? 3.4 : 1.9))
  } else if (!drag) free -= dt
  world.drawGlobe({ longitude, latitude, distance, picked: picked.value?.id ?? '', covered: width > height ? 0 : 0.44 }, dt)
}
function down(event: PointerEvent): void {
  root.value?.setPointerCapture(event.pointerId)
  drag = { x: event.clientX, y: event.clientY }
}
function move(event: PointerEvent): void {
  if (!drag) return
  free = 6
  longitude -= (event.clientX - drag.x) * 0.1 * (distance - 1)
  latitude = clamp(latitude + (event.clientY - drag.y) * 0.1 * (distance - 1), -75, 80)
  drag = { x: event.clientX, y: event.clientY }
}
function up(): void {
  drag = null
}

function take(): void {
  const route = picked.value
  if (!route || leaving.value) return
  free = 0
  leaving.value = true
  setTimeout(() => {
    emit('choose', { route: route.id, sports: sports.value, start: from.value })
  }, 900)
}

function lost(): void {
  if (world) emit('lost')
}
onMounted(() => {
  if (!canvas.value) return
  world = createWorld(canvas.value, window.innerWidth <= 860)
  world?.setGlobeRoutes(ROUTES)
  stop = runLoop(draw)
})
onBeforeUnmount(() => {
  stop?.()
  const old = world
  world = null
  old?.drop()
})
</script>

<template>
  <div :class="['journey', 'choosing', { leaving }]">
    <div
      ref="root"
      class="journey-map"
      data-layout-ignore
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
    >
      <canvas
        ref="canvas"
        role="img"
        aria-label="Wereldbol met de gekozen route"
        @webglcontextlost.prevent="lost"
      />
    </div>
    <div class="journey-panel">
      <div class="journey-wish">
        <h1>
          <strong>{{ number(wish) }}</strong> km ver
        </h1>
        <button
          v-if="current"
          type="button"
          class="journey-link"
          @click="emit('close')"
        >
          Terug
        </button>
      </div>
      <input
        v-model.number="slider"
        class="journey-slider"
        type="range"
        min="0"
        max="1"
        step="0.005"
        aria-label="Lengte van de route"
        :aria-valuetext="`${number(wish)} kilometer`"
      >
      <div
        class="journey-kinds"
        role="group"
        aria-label="Welke kilometers tellen mee"
      >
        <button
          v-for="kind in KINDS"
          :key="kind.id"
          type="button"
          :aria-pressed="kinds.has(kind.id)"
          @click="toggle(kind.id)"
        >
          {{ kind.label }}
        </button>
      </div>
      <div
        ref="cards"
        class="journey-routes"
        role="group"
        aria-label="Routes"
        data-layout-scroll-x
      >
        <button
          v-for="route in matches"
          :key="route.id"
          type="button"
          :aria-pressed="route.id === picked?.id"
          @click="picked = route"
        >
          <b>{{ route.name }}</b>
          <span>{{ route.country }}</span>
          <strong>{{ number(route.km) }} km</strong>
        </button>
      </div>
      <p class="journey-hint">
        {{ duration || 'Kies een route; je trainingen brengen je er langs.' }}
      </p>
      <div
        class="journey-kinds"
        role="group"
        aria-label="Vanaf wanneer tellen"
      >
        <button
          v-for="item in starts"
          :key="item.day"
          type="button"
          :aria-pressed="from === item.day"
          @click="from = item.day"
        >
          {{ item.label }}
        </button>
      </div>
      <button
        type="button"
        class="today-go journey-go"
        :disabled="!picked"
        @click="take"
      >
        Deze route kiezen
      </button>
    </div>
  </div>
</template>
