<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import type { Streams } from '@/domain/analysis'
import { flightClock, flightLine, flightSeconds, momentAt } from '@/domain/flight'
import { formatDuration } from '@/domain/workout'
import { clamp, ease, lerp } from '@/journey/gl'
import { along } from '@/journey/routes'
import { createWorld, headingAt, type World } from '@/journey/world'
import { reducedMotion, runLoop } from '@/studio/scene'

/** A flight over the training in the order it was done, on aerial photos and real heights. Drag to look around, pinch for the distance. */
const props = defineProps<{ name: string; streams: Streams; paceText: (pace: number) => string }>()
const emit = defineEmits<{ close: []; lost: [] }>()

const NEAR_KM = 0.85
const STEPS = 1000
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const line = flightLine(props.streams)
const clock = flightClock(props.streams)
const total = momentAt(props.streams, clock, 1)
const km = total.metres / 1000
const length = flightSeconds(km)
const still = reducedMotion()

const failed = ref(line === null)
const ready = ref(false)
const playing = ref(!still)
/** Part of the training that is flown, 0 to 1. Only this copy is reactive; the loop keeps its own. */
const shown = ref(0)
const moment = computed(() => momentAt(props.streams, clock, shown.value))
const distanceText = computed(() => (moment.value.metres / 1000).toFixed(2).replace('.', ','))
const spoken = computed(() => `${distanceText.value} km, ${formatDuration(moment.value.seconds)}`)

let world: World | null = null
let stop: (() => void) | undefined
let part = 0
let waited = 0
/** 1 is the whole training in view, 0 is close to the route. */
let whole = 1
let yaw = 0
let turn = 0
let tilt = 0.5
let zoom = 1
let dragged = false
const fingers = new Map<number, { x: number; y: number }>()

/** The middle of the route and the distance from which all of it fits in view. */
function overview(): { u: number; v: number; distance: number } {
  if (!line) return { u: 0, v: 0, distance: 1 }
  const [left, right] = [Math.min(...line.u), Math.max(...line.u)]
  const [top, bottom] = [Math.min(...line.v), Math.max(...line.v)]
  const v = (top + bottom) / 2
  const size = Math.max(right - left, bottom - top) * 40075 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * v))))
  return { u: (left + right) / 2, v, distance: Math.max(1.2, size * 2.4) }
}
const all = overview()

function draw(dt: number, quality: number): void {
  const box = canvas.value
  if (!world || !box || !line) return
  const width = box.clientWidth
  const height = box.clientHeight
  if (width === 0 || height === 0) return
  world.resize(width, height, Math.min(window.devicePixelRatio || 1, 2) * quality)
  if (!ready.value) {
    // Wait for the first photos, but never long.
    waited += dt
    if (still || waited > 4 || (waited > 0.5 && world.loading() === 0)) ready.value = true
  } else if (playing.value && whole < 0.35) {
    part = Math.min(1, part + dt / length)
    if (part === 1) playing.value = false
  }
  // Before the start and after the finish the whole training is in view.
  const far = !ready.value || (part === 1 && !playing.value) || (part === 0 && !playing.value) ? 1 : 0
  whole = still ? far : clamp(whole + Math.sign(far - whole) * dt * 0.4)
  const up = ease(whole)
  const { at } = momentAt(props.streams, clock, part)
  const wanted = headingAt(line, at, NEAR_KM * 1.4, km)
  let difference = (wanted - yaw) % (Math.PI * 2)
  if (difference > Math.PI) difference -= Math.PI * 2
  if (difference < -Math.PI) difference += Math.PI * 2
  yaw += difference * (still ? 1 : 1 - Math.exp(-dt * 0.9))
  if (ready.value && far === 1 && !dragged && !still) turn += dt * 0.04
  world.drawLand(
    {
      at,
      look: { u: lerp(along(line.u, at), all.u, up), v: lerp(along(line.v, at), all.v, up) },
      now: at,
      yaw: yaw + turn,
      pitch: lerp(tilt, Math.max(tilt, 0.95), up),
      distance: Math.exp(lerp(Math.log(NEAR_KM), Math.log(all.distance), up)) / zoom,
      covered: 0,
    },
    dt,
  )
  if (Math.abs(part - shown.value) * length > 0.15 || part === 1) shown.value = part
}

function toggle(): void {
  if (!playing.value && part === 1) part = 0
  playing.value = !playing.value
}
function seek(event: Event): void {
  playing.value = false
  part = Number((event.target as HTMLInputElement).value) / STEPS
  shown.value = part
}

function down(event: PointerEvent): void {
  canvas.value?.setPointerCapture(event.pointerId)
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  dragged = true
}
function move(event: PointerEvent): void {
  const old = fingers.get(event.pointerId)
  if (!old) return
  const [a, b] = [...fingers.values()]
  const span = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  if (!b) {
    turn -= (event.clientX - old.x) * 0.006
    tilt = clamp(tilt + (event.clientY - old.y) * 0.004, 0.2, 1.4)
  }
  old.x = event.clientX
  old.y = event.clientY
  if (a && b && span > 0) zoom = clamp((zoom * Math.hypot(a.x - b.x, a.y - b.y)) / span, 0.3, 2.5)
}
function up(event: PointerEvent): void {
  fingers.delete(event.pointerId)
}
function wheel(event: WheelEvent): void {
  zoom = clamp(zoom * Math.exp(-event.deltaY * 0.0012), 0.3, 2.5)
}
function lost(event: Event): void {
  event.preventDefault()
  // An iPhone takes the drawing away from an app in the background; a new flight can draw again.
  if (world) emit('lost')
}

onMounted(() => {
  dialog.value?.showModal()
  if (!line || !canvas.value) return
  world = createWorld(canvas.value, window.innerWidth <= 860, true)
  if (!world) {
    failed.value = true
    return
  }
  const heights = [...line.h]
  world.setRoute({ km, low: Math.min(...heights), high: Math.max(...heights) }, line)
  yaw = headingAt(line, 0, NEAR_KM * 1.4, km)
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
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="flight"
      :aria-label="`Vlucht over ${name}`"
      @cancel.prevent="emit('close')"
    >
      <header>
        <h2>{{ name }}</h2>
        <button
          type="button"
          class="flight-close"
          aria-label="Sluiten"
          @click="emit('close')"
        >
          <AppIcon name="close" />
        </button>
      </header>
      <div
        class="flight-land"
        data-layout-ignore
      >
        <p v-if="failed">
          Dit toestel kan de vlucht niet tekenen.
        </p>
        <canvas
          v-else
          ref="canvas"
          role="img"
          aria-label="De route van deze training, gezien vanuit de lucht"
          @pointerdown="down"
          @pointermove="move"
          @pointerup="up"
          @pointercancel="up"
          @wheel.prevent="wheel"
          @webglcontextlost="lost"
        />
        <p
          v-if="!failed && !ready"
          role="status"
        >
          Luchtfoto's laden
        </p>
        <small v-if="!failed">Luchtfoto: Beeldmateriaal.nl, PDOK (CC BY 4.0). Satelliet: EOX, Sentinel-2 2016. Hoogte: Mapzen, AWS.</small>
      </div>
      <footer v-if="!failed">
        <dl>
          <div><dt>Afstand</dt><dd>{{ distanceText }}<small>km</small></dd></div>
          <div><dt>Tijd</dt><dd>{{ formatDuration(moment.seconds) }}</dd></div>
          <div><dt>Tempo</dt><dd>{{ moment.pace ? paceText(moment.pace) : '–' }}</dd></div>
          <div v-if="streams.hr">
            <dt>Hartslag</dt><dd>{{ moment.hr ?? '–' }}</dd>
          </div>
          <div v-if="streams.alt">
            <dt>Hoogte</dt><dd>{{ moment.height === null ? '–' : Math.round(moment.height) }}<small>m</small></dd>
          </div>
        </dl>
        <div class="flight-controls">
          <AppButton
            v-if="!still"
            variant="primary"
            :disabled="!ready"
            @click="toggle"
          >
            {{ playing ? 'Pauze' : shown === 1 ? 'Opnieuw' : 'Verder' }}
          </AppButton>
          <input
            type="range"
            min="0"
            :max="STEPS"
            :value="Math.round(shown * STEPS)"
            aria-label="Plek in de training"
            :aria-valuetext="spoken"
            @input="seek"
          >
        </div>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.flight { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: var(--bg); color: var(--text); overflow: hidden; }
.flight[open] { display: flex; flex-direction: column; }
.flight header { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: calc(var(--sp-2) + env(safe-area-inset-top)) var(--sp-2) var(--sp-2) var(--page-pad); }
.flight h2 { margin: 0; min-width: 0; font-size: 20px; font-stretch: var(--narrow); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.flight-close { flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; background: none; color: inherit; }
.flight-land { position: relative; flex: 1; min-height: 0; background: var(--panel); }
.flight-land canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
.flight-land p { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; pointer-events: none; }
.flight-land small { position: absolute; left: 0; right: 0; bottom: 0; padding: 12px var(--sp-2) 3px; font-size: 10px; line-height: 1.3; color: #fff; background: linear-gradient(transparent, rgba(0, 0, 0, .6)); pointer-events: none; }
.flight footer { padding: var(--sp-3) var(--page-pad) calc(var(--sp-3) + env(safe-area-inset-bottom)); }
.flight dl { display: flex; justify-content: space-between; gap: var(--sp-2); max-width: 720px; margin: 0 auto var(--sp-3); }
.flight dt { font-size: 12px; color: var(--muted); }
.flight dd { margin: 0; font-size: 20px; font-weight: 700; font-stretch: var(--narrow); font-variant-numeric: tabular-nums; white-space: nowrap; }
.flight dd small { margin-left: 2px; font-size: 12px; font-weight: 400; color: var(--muted); }
.flight-controls { display: flex; align-items: center; gap: var(--sp-4); max-width: 720px; margin: 0 auto; }
.flight-controls .btn { flex: none; min-width: 104px; }
.flight-controls input { flex: 1; min-width: 0; height: 44px; accent-color: var(--accent); }
</style>
