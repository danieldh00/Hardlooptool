<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'

import type { SportKind } from '@/domain/sport'

import { SPORTS } from './engine.js'
import { drawMini, miniScene } from './mini'
import { reducedMotion, runLoop } from './scene'

/** Six small living scenes, one per sport. */
const model = defineModel<SportKind>({ required: true })
const list = useTemplateRef<HTMLElement>('list')
const items = SPORTS.map((sport, index) => ({ id: sport.id as SportKind, name: sport.name, mini: miniScene(sport.id as SportKind, index * 0.17), wait: 0 }))
let stop: (() => void) | undefined
let turn = 0

// The chosen one moves smoothly, the others take turns: six athletes per frame would be too much for a phone.
function draw(dt: number, _quality: number, still: boolean): void {
  turn += 1
  const canvases = list.value?.querySelectorAll('canvas') ?? []
  canvases.forEach((canvas, index) => {
    const item = items[index]
    if (!item) return
    item.wait += dt
    if (!still && turn > 8 && item.id !== model.value && turn % items.length !== index) return
    drawMini(canvas, item.mini, item.wait * (item.id === model.value ? 1.1 : 0.75), still)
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
      :style="{ background: item.mini.background, color: item.mini.ink }"
      @click="model = item.id"
    >
      <canvas aria-hidden="true" /><span>{{ item.name }}</span>
    </button>
  </div>
</template>
