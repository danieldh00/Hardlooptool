<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import { athleteSex } from '@/composables/useAthlete'

import { athlete, lerp, one, palette, TAU } from './engine.js'
import { loadFigure } from './figure'
import { fitCanvas, newScene, runLoop } from './scene'
import { applyStature, INSEAM, standing } from './stature'

/** The athlete next to a measuring rod: drag up or down, or use the slider, until the height is right. */
const height = defineModel<number>({ required: true })
const props = defineProps<{ inseam?: number | null }>()

const MIN = 120
const MAX = 220
/** Metres that fit in the picture, with room for hair above the tallest person. */
const VIEW = 2.42
const canvas = useTemplateRef('canvas')
const scene = newScene('run', athleteSex.value)
scene.pal = palette(one(0))
scene.yaw = 1.12
scene.nopack = true
let shown = height.value
let stop: (() => void) | undefined
let drag: { y: number; from: number } | null = null

const metre = (box: number): number => (box * 0.93) / VIEW

function rod(c: CanvasRenderingContext2D, x: number, right: number, ground: number, u: number): void {
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  for (let cm = 0; cm <= 230; cm += 2) {
    const ten = cm % 10 === 0
    const y = ground - (cm / 100) * u
    c.fillStyle = ten ? '#ffffffb0' : '#ffffff48'
    c.fillRect(x, y - 0.5, ten ? 18 : 9, ten ? 1.5 : 1)
    if (cm % 20 !== 0 || cm === 0) continue
    c.font = '700 12px Instrument Sans, sans-serif'
    c.fillStyle = '#ffffffc4'
    c.fillText(String(cm), Math.min(x + 24, right - 26), y)
  }
}

function draw(dt: number, quality: number, still: boolean): void {
  if (!canvas.value) return
  const c = fitCanvas(canvas.value, quality)
  if (!c) return
  const { clientWidth: w, clientHeight: h } = canvas.value
  shown = still ? height.value : lerp(shown, height.value, 1 - Math.exp(-dt * 14))
  if (!still) scene.t += dt
  const u = metre(h)
  const ground = h * 0.95
  const cx = w * 0.4
  const sky = c.createLinearGradient(0, 0, 0, ground)
  sky.addColorStop(0, '#0d2140')
  sky.addColorStop(1, '#2a6f86')
  c.fillStyle = sky
  c.fillRect(0, 0, w, h)
  for (const [colour, base, wave] of [
    ['#23607a', 0.62, 0.09],
    ['#1d5a55', 0.36, 0.06],
  ] as const) {
    c.fillStyle = colour
    c.beginPath()
    c.moveTo(0, h)
    for (let x = 0; x <= w; x += 8) c.lineTo(x, ground - (base + wave * Math.sin((x / w) * 5 + base * 20)) * u)
    c.lineTo(w, h)
    c.fill()
  }
  c.fillStyle = '#17463c'
  c.fillRect(0, ground - 0.05 * u, w, h)
  rod(c, w * 0.76, w, ground, u)
  c.fillStyle = '#0a1c2a66'
  c.beginPath()
  c.ellipse(cx, ground, 0.34 * u, 0.045 * u, 0, 0, TAU)
  c.fill()
  scene.sex = athleteSex.value
  const tall = shown / 100
  applyStature(scene, { tall, inseam: props.inseam ? props.inseam / 100 : tall * INSEAM }, true)
  athlete(c, cx, ground, u, standing(scene.leg ?? 1, scene.t), scene.w, scene.pal, scene)
  const top = ground - tall * u
  c.fillStyle = '#3ddc84'
  c.fillRect(cx - 0.3 * u, top - 1, w * 0.76 + 22 - cx + 0.3 * u, 2)
}

function start(event: PointerEvent): void {
  drag = { y: event.clientY, from: height.value }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function move(event: PointerEvent): void {
  if (!drag || !canvas.value) return
  const cm = ((drag.y - event.clientY) / metre(canvas.value.clientHeight)) * 100
  height.value = Math.round(Math.min(MAX, Math.max(MIN, drag.from + cm)))
}

onMounted(() => {
  void loadFigure()
  stop = runLoop(draw, 60)
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div class="height-wall">
    <canvas
      ref="canvas"
      aria-hidden="true"
      @pointerdown="start"
      @pointermove="move"
      @pointerup="drag = null"
      @pointercancel="drag = null"
    />
    <p>
      <strong>{{ (height / 100).toFixed(2).replace('.', ',') }}</strong> m
    </p>
    <input
      v-model.number="height"
      type="range"
      aria-label="Lengte in centimeters"
      :aria-valuetext="`${String(height)} centimeter`"
      :min="MIN"
      :max="MAX"
    >
  </div>
</template>
