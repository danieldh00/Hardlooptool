<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'

import { athleteSex, athleteStature } from '@/composables/useAthlete'
import type { SportKind } from '@/domain/sport'

import { advance, athlete, blend, css, SPORTS, TAU, type Rgb } from './engine.js'
import { fitCanvas, newScene, reducedMotion, runLoop } from './scene'
import { applyStature } from './stature'

/** Six small living scenes, one per sport. */
const model = defineModel<SportKind>({ required: true })
const list = useTemplateRef<HTMLElement>('list')
const items = SPORTS.map((sport, index) => ({ id: sport.id as SportKind, name: sport.name, pal: sport.pal, scene: newScene(sport.id as SportKind, 'm', index * 0.17), wait: 0 }))
let stop: (() => void) | undefined
let turn = 0

const colour = (index: number, key: string, alpha = 1): string => css(items[index]?.scene.pal[key] as Rgb, alpha)

function drawItem(index: number, canvas: HTMLCanvasElement, dt: number, still: boolean): void {
  const item = items[index]
  const c = fitCanvas(canvas)
  if (!item || !c) return
  const { scene } = item
  const swim = item.id === 'swim'
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  const at = { gy: h - 9, u: ((h - 42) / 1.85) * (swim ? 0.95 : item.id === 'mobility' ? 0.86 : 1), cx: w * (swim ? 0.52 : 0.6) }
  scene.sex = athleteSex.value
  applyStature(scene, athleteStature.value)
  if (!still) advance(scene, dt)
  c.fillStyle = colour(index, 's1')
  c.fillRect(0, 0, w, h)
  c.fillStyle = colour(index, 'sun', 0.5)
  c.beginPath()
  c.arc(w * 0.74, h * 0.74, h * 0.42, 0, TAU)
  c.fill()
  c.fillStyle = colour(index, 'g')
  c.fillRect(0, at.gy, w, 20)
  scene.fx = at.cx
  athlete(c, at.cx, at.gy - (swim ? 5 : 0), at.u, blend([...scene.w, 0], scene.phase, scene.I), scene.w, scene.pal, scene)
  if (!swim) return
  c.fillStyle = colour(index, 'path', 0.8)
  c.beginPath()
  c.moveTo(0, h)
  for (let x = 0; x <= w + 4; x += 4) c.lineTo(x, at.gy - 2 + Math.sin(x * 0.16 + scene.t * 5) * 1.6)
  c.lineTo(w + 4, h)
  c.fill()
}

// The chosen one moves smoothly, the others take turns: six athletes per frame would be too much for a phone.
function draw(dt: number, _quality: number, still: boolean): void {
  turn += 1
  const canvases = list.value?.querySelectorAll('canvas') ?? []
  canvases.forEach((canvas, index) => {
    const item = items[index]
    if (!item) return
    item.wait += dt
    if (!still && turn > 8 && item.id !== model.value && turn % items.length !== index) return
    drawItem(index, canvas, item.wait * (item.id === model.value ? 1.1 : 0.75), still)
    item.wait = 0
  })
}

function reveal(sport: SportKind, smooth: boolean): void {
  const box = list.value
  const button = box?.children[items.findIndex((item) => item.id === sport)] as HTMLElement | undefined
  if (box && button && box.scrollWidth > box.clientWidth && typeof box.scrollTo === 'function') {
    box.scrollTo({ left: button.offsetLeft - box.clientWidth / 2 + button.offsetWidth / 2, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
  }
}
watch(model, (sport) => {
  reveal(sport, true)
})
onMounted(() => {
  reveal(model.value, false)
  stop = runLoop(draw, 30)
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div
    ref="list"
    class="sport-pick"
    role="group"
    aria-label="Kies een sport"
    data-layout-scroll-x
  >
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      :aria-pressed="model === item.id"
      :style="{ background: item.pal.s1, color: item.pal.ink }"
      @click="model = item.id"
    >
      <canvas aria-hidden="true" /><span>{{ item.name }}</span>
    </button>
  </div>
</template>
