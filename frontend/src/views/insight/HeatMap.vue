<script setup lang="ts">
import { computed } from 'vue'

import type { LatLon } from '@/domain/routeplan'
import type { Line } from '@/domain/tracks'
import { type Paint, traceLine } from '@/views/insight/ground'
import GroundMap from '@/views/insight/GroundMap.vue'

/** All lines on one dark map: the more often a road was taken, the brighter it glows. */
const props = defineProps<{ lines: Line[]; /** Points that must be in view at first. */ fit: LatLon[] }>()

/** From once (dark red) by often (orange, yellow) to daily (almost white), for the 256 levels of a pixel. */
const HEAT = ((): Uint8ClampedArray => {
  const stops: [number, number, number, number][] = [[0, 150, 50, 40], [0.3, 226, 92, 48], [0.6, 246, 168, 62], [0.85, 255, 226, 120], [1, 255, 250, 225]]
  const out = new Uint8ClampedArray(256 * 3)
  for (let level = 0; level < 256; level++) {
    const value = level / 255
    const above = Math.max(1, stops.findIndex(([at]) => at >= value))
    const low = stops[above - 1] ?? [0, 0, 0, 0]
    const high = stops[above] ?? low
    const f = (value - low[0]) / (high[0] - low[0] || 1)
    for (let c = 0; c < 3; c++) out[level * 3 + c] = (low[c + 1] ?? 0) + f * ((high[c + 1] ?? 0) - (low[c + 1] ?? 0))
  }
  return out
})()

const paint = computed<Paint>(() => {
  const { lines } = props
  return (context, ground) => {
    // Every pass covers a part of what was still open, so the difference between 1 and 5 times shows more than 50 and 55.
    context.strokeStyle = 'rgb(255 255 255 / .16)'
    context.lineWidth = ground.zoom >= 15 ? 5 : ground.zoom >= 13 ? 3.5 : 2.5
    for (const line of lines) {
      context.beginPath()
      if (traceLine(context, ground, line.lat.length, (i) => ({ lat: line.lat[i] ?? 0, lon: line.lon[i] ?? 0 }))) context.stroke()
    }
    colour(context)
  }
})

/** Turns how often a pixel was covered into its colour. */
function colour(context: CanvasRenderingContext2D): void {
  const image = context.getImageData(0, 0, context.canvas.width, context.canvas.height)
  const { data } = image
  for (let i = 3; i < data.length; i += 4) {
    const level = data[i] ?? 0
    if (level === 0) continue
    data[i - 3] = HEAT[level * 3] ?? 0
    data[i - 2] = HEAT[level * 3 + 1] ?? 0
    data[i - 1] = HEAT[level * 3 + 2] ?? 0
    // One pass (level 41) is already well visible; the soft edge of a line stays soft.
    data[i] = Math.min(255, level * 5)
  }
  context.putImageData(image, 0, 0)
}
</script>

<template>
  <GroundMap
    :paint="paint"
    :fit="fit"
  />
</template>
