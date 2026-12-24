<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { runLoop } from '@/studio/scene'

import { clamp, ease, lerp } from './gl'
import type { JourneyLine, JourneyRoute } from './routes'
import { createWorld, headingAt, type World } from './world'

/** The flight over the real landscape of the route. Drag to look around, pinch or scroll for the distance. */
const props = defineProps<{
  route: JourneyRoute
  line: JourneyLine
  /** Position of the user along the route (0..1), and where the opening flight starts. */
  now: number
  from: number
}>()
const emit = defineEmits<{ at: [f: number]; ready: []; lost: [] }>()

const HOME_KM = 13
const root = useTemplateRef<HTMLElement>('root')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const names = useTemplateRef<HTMLElement[]>('names')
const failed = ref(false)

let world: World | null = null
let stop: (() => void) | undefined
let at = props.from
let goal = props.now
let flight: { from: number; to: number; time: number; length: number } | null = null
let yaw = 0
let turn = 0
let pitch = 0.36
let zoom = 1
let distance = 60
let idle = 0
let announced = -1
let waited = 0
let started = false
const fingers = new Map<number, { x: number; y: number }>()

function begin(): void {
  world?.setRoute(props.route, props.line)
  at = props.from
  goal = props.now
  flight = null
  turn = 0.35
  zoom = 1
  distance = 70
  pitch = 0.75
  started = false
  waited = 0
  yaw = headingAt(props.line, at, 30, props.route.km)
}

/** Flies the part that is already done, from the start to where the user is now. */
function fly(): void {
  const km = props.now * props.route.km
  if (km < 0.5) return
  at = 0
  goal = props.now
  turn = 0
  flight = { from: 0, to: props.now, time: 0, length: clamp(9 + km / 40, 10, 32) }
  yaw = headingAt(props.line, 0, 30, props.route.km)
}
function goTo(f: number): void {
  flight = null
  goal = clamp(f)
}
defineExpose({ fly, goTo })

function draw(dt: number, quality: number, still: boolean): void {
  const box = root.value
  if (!world || !box) return
  const width = box.clientWidth
  const height = box.clientHeight
  if (width === 0 || height === 0) return
  world.resize(width, height, Math.min(window.devicePixelRatio || 1, 2) * quality)
  const near = (rate: number): number => (still ? 1 : 1 - Math.exp(-dt * rate))
  const before = at
  if (flight) {
    flight.time += dt
    at = lerp(flight.from, flight.to, still ? 1 : ease(flight.time / flight.length))
    if (still || flight.time >= flight.length) flight = null
  } else if (started) {
    at = Math.abs(goal - at) < 1e-6 ? goal : lerp(at, goal, near(1.6))
  }
  // The faster we go, the higher the camera: the landscape stays readable and the tiles can keep up.
  const speed = still || dt === 0 ? 0 : (Math.abs(at - before) * props.route.km) / dt
  const wide = width > height ? 1.15 : 1
  distance = lerp(distance, clamp(Math.max(HOME_KM * wide, speed * 1.5) / zoom, 3, 900), near(started ? 1.1 : 0))
  pitch = lerp(pitch, clamp(tilt + clamp((distance - HOME_KM * 2) / 500) * 0.5, 0.12, 1.35), near(started ? 1.1 : 0))
  const heading = headingAt(props.line, at, distance * 2.4, props.route.km)
  let difference = (heading - yaw) % (Math.PI * 2)
  if (difference > Math.PI) difference -= Math.PI * 2
  if (difference < -Math.PI) difference += Math.PI * 2
  yaw += difference * near(flight ? 1.4 : 0.9)
  idle += dt
  if (!still && !flight && fingers.size === 0 && idle > 5) turn += dt * 0.025
  world.drawLand({ at, now: props.now, yaw: yaw + turn, pitch, distance, covered: width > height ? 0.12 : 0.17 }, dt)
  // Wait for the first landscape before the descent, but never long.
  if (!started) {
    waited += dt
    if (still || waited > 3.5 || (waited > 0.4 && world.loading() === 0)) {
      started = true
      emit('ready')
    }
  }
  placeNames(width, height)
  if (Math.abs(at - announced) * props.route.km > 0.05) {
    announced = at
    emit('at', at)
  }
}

/** Puts the place names on the land; a name that would touch an earlier one stays hidden. */
function placeNames(width: number, height: number): void {
  const taken: { x: number; y: number; w: number }[] = []
  props.route.places.forEach(([f], index) => {
    const el = names.value?.[index]
    if (!el || !world) return
    const spot = world.label(f)
    const half = el.offsetWidth / 2
    const clear =
      started &&
      spot.visible &&
      spot.x > half + 8 &&
      spot.x < width - half - 8 &&
      spot.y > height * (width > height ? 0.08 : 0.27) &&
      spot.y < height * 0.62 &&
      !taken.some((other) => Math.abs(other.x - spot.x) < other.w + half + 8 && Math.abs(other.y - spot.y) < 30)
    el.style.opacity = clear ? '1' : '0'
    if (!clear) return
    taken.push({ x: spot.x, y: spot.y, w: half })
    el.style.transform = `translate(${spot.x}px, ${spot.y}px) translate(-50%, -100%)`
  })
}

let tilt = 0.34
function down(event: PointerEvent): void {
  root.value?.setPointerCapture(event.pointerId)
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
}
function move(event: PointerEvent): void {
  const old = fingers.get(event.pointerId)
  if (!old) return
  idle = 0
  const [a, b] = [...fingers.values()]
  if (a && b) {
    const span = Math.hypot(a.x - b.x, a.y - b.y)
    old.x = event.clientX
    old.y = event.clientY
    if (span > 0) zoom = clamp((zoom * Math.hypot(a.x - b.x, a.y - b.y)) / span, 0.06, 2.6)
    return
  }
  turn -= (event.clientX - old.x) * 0.006
  tilt = clamp(tilt + (event.clientY - old.y) * 0.004, 0.14, 1.3)
  old.x = event.clientX
  old.y = event.clientY
}
function up(event: PointerEvent): void {
  fingers.delete(event.pointerId)
}
function wheel(event: WheelEvent): void {
  idle = 0
  zoom = clamp(zoom * Math.exp(-event.deltaY * 0.0012), 0.06, 2.6)
}
function lost(event: Event): void {
  event.preventDefault()
  if (world) emit('lost')
}

watch(() => props.route.id, begin)
watch(
  () => props.now,
  (now) => {
    if (!flight) goal = now
  },
)
onMounted(() => {
  if (canvas.value) world = createWorld(canvas.value, window.innerWidth <= 860)
  if (!world) {
    failed.value = true
    emit('ready')
    return
  }
  begin()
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
  <div
    ref="root"
    class="journey-map"
    data-layout-ignore
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @wheel.prevent="wheel"
  >
    <canvas
      ref="canvas"
      role="img"
      :aria-label="`Landschap van ${route.name}, gezien vanuit de lucht`"
      @webglcontextlost="lost"
    />
    <p v-if="failed">
      Dit toestel kan het landschap niet tekenen.
    </p>
    <div aria-hidden="true">
      <span
        v-for="[f, name] in route.places"
        :key="`${route.id}-${f}`"
        ref="names"
        class="journey-place"
      >{{ name }}</span>
    </div>
  </div>
</template>
