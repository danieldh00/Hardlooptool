<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'

import type { SportKind } from '@/domain/sport'

import { loadFigure } from './figure'
import { drawMini, miniScene } from './mini'
import { runLoop } from './scene'

/** Doors to other screens, each with its own small living scene. */
const props = defineProps<{ tiles: { to: string; title: string; hint: string; sport: SportKind }[] }>()
const grid = useTemplateRef<HTMLElement>('grid')
const items = props.tiles.map((tile, index) => ({ ...tile, mini: miniScene(tile.sport, index * 0.21), wait: 0 }))
let stop: (() => void) | undefined
let turn = 0

// They take turns, two per frame, so a phone keeps up.
function draw(dt: number, _quality: number, still: boolean): void {
  turn += 1
  const half = Math.ceil(items.length / 2)
  grid.value?.querySelectorAll('canvas').forEach((canvas, index) => {
    const item = items[index]
    if (!item) return
    item.wait += dt
    if (!still && turn > 8 && turn % half !== index % half) return
    drawMini(canvas, item.mini, item.wait * 0.8, still, 0.68, 34)
    item.wait = 0
  })
}
onMounted(() => {
  void loadFigure()
  stop = runLoop(draw, 30)
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <nav
    ref="grid"
    class="scene-tiles"
    aria-label="Meer schermen"
  >
    <RouterLink
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      :style="{ background: item.mini.background, color: item.mini.ink }"
    >
      <canvas aria-hidden="true" /><strong>{{ item.title }}</strong><small>{{ item.hint }}</small>
    </RouterLink>
  </nav>
</template>
