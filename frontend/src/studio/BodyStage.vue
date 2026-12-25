<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { athleteSex } from '@/composables/useAthlete'

import type { Body, BodyState } from './body.js'
import { clamp, hex, lerp, smooth, WALK_STRIDE, type Rgb } from './engine.js'
import { createBody } from './figure'
import { runLoop } from './scene'

/** The athlete to look at from all sides; the training load glows through the clothes per muscle group. */
export interface BodySpot {
  /** 1 shoulders, 2 heart, 3 core, 4 thighs, 5 calves. */
  zone: number
  value: string
  label: string
  /** 0..1, decides colour and strength of the glow. */
  load: number
}
const props = defineProps<{ spots: BodySpot[]; heartRate: number | null }>()
const selected = defineModel<number>({ required: true })

/** Strides per second of a calm walk: about 100 steps per minute. */
const PACE = 0.84

/** Bone, offset from it, side of the screen and height of the label. */
const PLACES: Record<number, { bone: number; offset: number[]; side: number; y: number }> = {
  1: { bone: 7, offset: [-0.45, -0.15, 0.5], side: -1, y: 0.28 },
  2: { bone: 2, offset: [0.5, 1.6, 1.45], side: 1, y: 0.19 },
  3: { bone: 1, offset: [0.7, 0.9, 1.3], side: -1, y: 0.4 },
  4: { bone: 13, offset: [-0.35, -2.2, 1], side: 1, y: 0.54 },
  5: { bone: 11, offset: [0.4, -2.1, -0.1], side: -1, y: 0.56 },
}
const KIT = { m: ['#e9ebee', '#17191d', '#30353d', '#d9dce0'], f: ['#54606c', '#17191d', '#30353d', '#d9dce0'] }
const COOL = hex('#3fb6c8')
const WARM = hex('#ffd23f')
const HOT = hex('#ff4f38')
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const heat = (load: number): Rgb => (load < 0.5 ? mix(COOL, WARM, load * 2) : mix(WARM, HOT, load * 2 - 1))
/** The heart is always red; muscles go from cool to hot. */
const colorOf = (spot: BodySpot): Rgb => (spot.zone === 2 ? HOT : heat(spot.load))
const css = (spot: BodySpot): string => `rgb(${colorOf(spot).map(Math.round).join(' ')})`

const root = useTemplateRef<HTMLElement>('root')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const failed = ref(false)

let body: Body | null = null
let stop: (() => void) | undefined
let gone = false
let spin = 1.4
let begun = 0
let drag: number | null = null
const state: BodyState = { sex: 0, rot: -1.1, tilt: 0.06, t: 0, form: 0, asp: 1, dpr: 1, sel: -1, beat: 0, H: 1, off: [0, 0], sc: 0.8, ph: 0.12, go: 0, fist: true }

function draw(dt: number, quality: number, still: boolean): void {
  const box = root.value
  const view = canvas.value
  if (!body || !box || !view || box.clientWidth === 0) return
  // Scrolled out of sight: nothing to draw.
  const place = box.getBoundingClientRect()
  if (place.bottom < 0 || place.top > window.innerHeight) return
  const width = box.clientWidth
  const height = box.clientHeight
  const scale = Math.min(window.devicePixelRatio || 1, 2) * quality
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  if (view.width !== w) view.width = w
  if (view.height !== h) view.height = h
  if (still) {
    state.form = 1
    state.rot = 0.5
  } else {
    state.t += dt
    state.ph += dt * PACE
    state.go = state.ph * WALK_STRIDE
    // On the clock, not per frame: the labels must also appear in time on a slow device.
    begun = begun || performance.now()
    state.form = Math.min(1, (performance.now() - begun) / 1900)
    state.beat = ((state.t * (props.heartRate ?? 55)) / 60) % 1
    if (drag === null) {
      spin = lerp(spin, 0.22, Math.min(1, dt * 1.6))
      state.rot += spin * dt
    }
  }
  const sex = athleteSex.value
  state.sex = sex === 'f' ? 1 : 0
  state.kit = KIT[sex]
  state.asp = (width / height) * 1.08
  state.dpr = scale
  state.H = height / 860
  state.off = [0, 0.07]
  state.sel = selected.value
  const load = [0, 0, 0, 0, 0, 0]
  const colors: Rgb[] = [COOL, COOL, COOL, COOL, COOL, COOL]
  for (const spot of props.spots) {
    load[spot.zone] = Math.max(0.05, spot.load)
    colors[spot.zone] = colorOf(spot)
  }
  body.pose(state, state.ph % 1)
  body.draw(view, state, colors, load)
  placeLabels(width, height)
}

/** Labels stay on their side; a thin line follows the turning muscle. */
function placeLabels(width: number, height: number): void {
  if (!body) return
  const shown = smooth(clamp(state.form * 2 - 1))
  const reach = Math.min(width / 2 - 20, height * 0.42)
  for (const spot of props.spots) {
    const at = PLACES[spot.zone]
    const mine = `[data-zone="${String(spot.zone)}"]`
    const label = root.value?.querySelector<HTMLElement>(`button${mine}`)
    const line = root.value?.querySelector<SVGPathElement>(`path${mine}`)
    const dot = root.value?.querySelector<SVGCircleElement>(`circle${mine}`)
    if (!at || !label || !line || !dot) continue
    const [px, py] = body.project(state, body.bend(state, at.bone, at.offset), width, height)
    const own = label.offsetWidth
    const x = at.side > 0 ? width / 2 + reach - own : width / 2 - reach
    const y = height * at.y
    label.style.transform = `translate(${x}px, ${y}px)`
    label.style.opacity = String(shown)
    const from = at.side > 0 ? x - 8 : x + own + 8
    const on = selected.value === spot.zone
    line.setAttribute('d', `M${from} ${y + 22}L${from - at.side * 18} ${y + 22}L${px} ${py}`)
    line.style.stroke = on ? css(spot) : '#fff'
    line.style.opacity = String(shown * (on ? 1 : 0.42))
    dot.setAttribute('cx', String(px))
    dot.setAttribute('cy', String(py))
    dot.setAttribute('r', String(spot.zone === 2 ? 4 + 5 * Math.exp(-state.beat * 6) : 4))
    dot.style.fill = css(spot)
    dot.style.opacity = String(shown)
  }
}

function down(event: PointerEvent): void {
  drag = event.clientX
  canvas.value?.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent): void {
  if (drag === null) return
  const turn = (event.clientX - drag) * 0.011
  state.rot += turn
  spin = clamp(turn * 60, -9, 9)
  drag = event.clientX
}
function up(): void {
  drag = null
}
async function start(): Promise<void> {
  if (!canvas.value) return
  try {
    const made = await createBody(canvas.value)
    if (gone) return
    body = made
    failed.value = !made
  } catch {
    failed.value = true
  }
  if (body) stop = runLoop(draw)
}
watch(
  () => props.spots.length,
  () => {
    if (!props.spots.some((spot) => spot.zone === selected.value)) selected.value = -1
  },
)
const emit = defineEmits<{ lost: [] }>()
onMounted(() => void start())
onBeforeUnmount(() => {
  gone = true
  stop?.()
  const context = body ? canvas.value?.getContext('webgl') : null
  body = null
  context?.getExtension('WEBGL_lose_context')?.loseContext()
})
function lost(): void {
  if (body) emit('lost')
}
</script>

<template>
  <div
    ref="root"
    class="body-stage"
    data-layout-ignore
  >
    <canvas
      ref="canvas"
      role="img"
      aria-label="Draaibaar 3D-lichaam, gekleurd naar belasting per spiergroep"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @webglcontextlost.prevent="lost"
    />
    <svg aria-hidden="true">
      <template
        v-for="spot in spots"
        :key="spot.zone"
      >
        <path :data-zone="spot.zone" />
        <circle :data-zone="spot.zone" />
      </template>
    </svg>
    <button
      v-for="spot in spots"
      :key="spot.zone"
      :data-zone="spot.zone"
      type="button"
      :class="{ flat: failed }"
      :aria-pressed="selected === spot.zone"
      :style="{ '--c': css(spot) }"
      @click="selected = selected === spot.zone ? -1 : spot.zone"
    >
      <strong>{{ spot.value }}</strong>{{ spot.label }}
    </button>
  </div>
</template>
