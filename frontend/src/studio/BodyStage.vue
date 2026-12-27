<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { athleteSex } from '@/composables/useAthlete'

import { headwear, type AthleteMood, type Outfit, type Sky } from '@/domain/athlete-mood'

import { Breath, drawFall, type AirView } from './air'
import { TIRED_STRIDE, type Body, type BodyState } from './body.js'
import { clamp, hex, lerp, smooth, SPORTS, type Rgb } from './engine.js'
import { drawDusk, drawShadow, type DuskView } from './dusk'
import { createBody } from './figure'
import { fitCanvas, runLoop } from './scene'

/**
 * The athlete running in slow motion, to look at from all sides; the training load glows through the clothes per muscle
 * group. Pace, posture and face follow how the user is doing, clothes and landscape follow the weather.
 */
export interface BodySpot {
  /** 1 shoulders, 2 heart, 3 core, 4 thighs, 5 calves. */
  zone: number
  value: string
  label: string
  /** 0..1, decides colour and strength of the glow. */
  load: number
}
const props = defineProps<{ spots: BodySpot[]; heartRate: number | null; mood: AthleteMood; outfit: Outfit; sky: Sky }>()
const selected = defineModel<number>({ required: true })

/** Strides per second: about a third of real running, slow enough to see the muscles at work. */
const pace = (mood: AthleteMood): number => (mood.walk ? 0.5 : 0.44 + 0.2 * mood.effort)
/** Metres per stride, so the track moves exactly as fast as the planted foot. */
const stride = (mood: AthleteMood): number => (mood.walk ? TIRED_STRIDE : SPORTS[0]?.speed?.(mood.effort) ?? 2.5)
/** Running to the right, turned a little towards you. */
const SIDE = 1.12
/** Size of the body, and where it stands: the feet at almost three quarters of the height. */
const SIZE = 0.66
const RISE = 0.16
const LIGHT = { k: [1.25, 1, 0.85], r: [1.3, 0.62, 0.35], a: [0.3, 0.42, 0.62] } satisfies BodyState['light']

/** Bone, offset from it, side of the screen and height of the label. */
const PLACES: Record<number, { bone: number; offset: number[]; side: number; y: number }> = {
  1: { bone: 7, offset: [-0.45, -0.15, 0.5], side: -1, y: 0.285 },
  2: { bone: 2, offset: [0.5, 1.6, 1.45], side: 1, y: 0.17 },
  3: { bone: 1, offset: [0.3, 0.9, 1.3], side: -1, y: 0.4 },
  4: { bone: 13, offset: [-0.35, -2.2, 1], side: 1, y: 0.46 },
  5: { bone: 14, offset: [-0.4, -1.9, -0.1], side: -1, y: 0.53 },
}
const KIT = { m: ['#e9ebee', '#17191d', '#30353d', '#d9dce0', '#2f6f5e'], f: ['#54606c', '#17191d', '#30353d', '#d9dce0', '#2f6f5e'] }
/** The mouth, beside the bone of the head. */
const HEAD = 3
const MOUTH = [0, 0.4, 1.6]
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
const backdrop = useTemplateRef<HTMLCanvasElement>('backdrop')
const front = useTemplateRef<HTMLCanvasElement>('front')
const failed = ref(false)

let body: Body | null = null
let stop: (() => void) | undefined
let gone = false
let begun = 0
let released = 0
let drag: number | null = null
let run = 0
const breath = new Breath()
const state: BodyState = { sex: 0, rot: SIDE, tilt: 0.05, t: 0, form: 0, asp: 1, dpr: 1, sel: -1, beat: 0, H: 1, off: [0, RISE], sc: SIZE, ph: 0.3, fist: true, light: LIGHT }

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
  const { mood, outfit } = props
  let moved = 0
  if (still) {
    state.form = 1
  } else {
    state.t += dt
    state.ph += dt * pace(mood)
    moved = dt * pace(mood) * stride(mood)
    run += moved
    // On the clock, not per frame: the labels must also appear in time on a slow device.
    begun = begun || performance.now()
    state.form = Math.min(1, (performance.now() - begun) / 1900)
    state.beat = ((state.t * (props.heartRate ?? 55)) / 60) % 1
    // Let go: a moment to look, then the shortest way back to running along the track.
    if (drag === null && performance.now() - released > 2500) {
      const turn = state.rot - SIDE
      const away = turn - Math.round(turn / (Math.PI * 2)) * Math.PI * 2
      state.rot = SIDE + away * Math.exp(-dt * 2.2)
    }
  }
  const sex = athleteSex.value
  state.sex = sex === 'f' ? 1 : 0
  state.kit = KIT[sex]
  state.mood = mood
  state.wear = outfit.tights ? 6 : 0
  state.warm = { ...outfit, hat: headwear(athleteSex.value, outfit) }
  state.look = [mood.sleepy, mood.smile, outfit.gloves ? 1 : 0]
  state.asp = width / height
  state.dpr = scale
  state.H = height / 860
  state.sel = selected.value
  const load = [0, 0, 0, 0, 0, 0]
  const colors: Rgb[] = [COOL, COOL, COOL, COOL, COOL, COOL]
  for (const spot of props.spots) {
    // a light load still has to show on a running body
    load[spot.zone] = clamp(Math.max(0.35, spot.load * 1.25))
    colors[spot.zone] = colorOf(spot)
  }
  body.pose(state, state.ph % 1)
  drawBackdrop(width, height, quality, still ? 0 : dt, moved)
  body.draw(view, state, colors, load)
  drawFront(width, height, quality)
  placeLabels(width, height)
}

function air(width: number, height: number): AirView {
  const metre = (SIZE * height) / 2
  const ground = body?.project(state, [0, 0, 0], width, height)[1] ?? height
  return { width, height, floor: ground + metre * 0.2, metre, run, time: state.t }
}

function drawBackdrop(width: number, height: number, quality: number, dt: number, moved: number): void {
  const context = backdrop.value ? fitCanvas(backdrop.value, quality) : null
  if (!context || !body) return
  const metre = (SIZE * height) / 2
  const ground = body.project(state, [0, 0, 0], width, height)[1]
  const view: DuskView = { width, height, metre, run, ground, sky: props.sky }
  drawDusk(context, view)
  drawFall(context, air(width, height), props.sky, false)
  drawBreath(context, width, height, dt, moved)
  // Both soles in the current pose; the lowest one tells how far the runner is off the ground.
  const lowest = Math.min(...[12, 15].map((foot) => body?.bend(state, foot, [0, -0.9, 0.9])[1] ?? 0))
  drawShadow(context, view, clamp(lowest / 0.12) * state.form)
}

/** Behind the body: the breath leaves the mouth and stays behind while the runner moves on. */
function drawBreath(context: CanvasRenderingContext2D, width: number, height: number, dt: number, moved: number): void {
  // A still picture (reduced motion) has no breath.
  if (!body || !props.sky.breath || state.form < 1 || dt === 0) return
  const metre = (SIZE * height) / 2
  const [x, y] = body.project(state, body.bend(state, HEAD, MOUTH), width, height)
  const [ahead, under] = body.project(state, body.bend(state, HEAD, [0, 0.2, 4]), width, height)
  const long = metre * 0.24
  // Out during two steps, in during the next two.
  breath.step(dt, moved, (state.ph * (props.mood.walk ? 0.7 : 0.5)) % 1 < 0.3, [x, y], [(ahead - x) / long, (under - y) / long], metre)
  breath.draw(context, metre)
}

function drawFront(width: number, height: number, quality: number): void {
  const context = props.sky.falling && front.value ? fitCanvas(front.value, quality * 0.75) : null
  if (!context) return
  context.clearRect(0, 0, width, height)
  drawFall(context, air(width, height), props.sky, true)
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
  state.rot += (event.clientX - drag) * 0.011
  drag = event.clientX
}
function up(): void {
  drag = null
  released = performance.now()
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
      ref="backdrop"
      aria-hidden="true"
    />
    <canvas
      ref="canvas"
      role="img"
      :aria-label="`Draaibare ${mood.walk ? 'wandelaar' : 'hardloper'} in 3D, gekleurd naar belasting per spiergroep`"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @webglcontextlost.prevent="lost"
    />
    <canvas
      v-if="sky.falling"
      ref="front"
      class="air"
      aria-hidden="true"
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
