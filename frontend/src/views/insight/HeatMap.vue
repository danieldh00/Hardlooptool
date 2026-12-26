<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { mapView, panCenter, zoomCenter, type LatLon, type ViewState } from '@/domain/routeplan'
import type { Line } from '@/domain/tracks'

/** All lines on one dark map: the more often a road was taken, the brighter it glows. Drag, pinch, scroll or use the buttons. */
const props = defineProps<{ lines: Line[]; /** Points that must be in view at first. */ fit: LatLon[] }>()

const box = useTemplateRef<HTMLElement>('box')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = ref({ width: 340, height: 480 })
const view = ref<ViewState | null>(null)
watch(() => props.fit, () => (view.value = null))
const shown = computed(() => mapView(props.fit, size.value.width, size.value.height, view.value))

// ---- drawing ----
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

function draw(): void {
  const element = canvas.value
  const context = element?.getContext('2d', { willReadFrequently: true })
  if (!element || !context) return
  const { width, height } = size.value
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  element.width = Math.round(width * ratio)
  element.height = Math.round(height * ratio)
  context.scale(ratio, ratio)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  // Every pass covers a part of what was still open, so the difference between 1 and 5 times shows more than 50 and 55.
  context.strokeStyle = 'rgb(255 255 255 / .16)'
  context.lineWidth = shown.value.zoom >= 15 ? 5 : shown.value.zoom >= 13 ? 3.5 : 2.5
  const { project } = shown.value
  for (const line of props.lines) {
    const count = line.lat.length
    const points: { x: number; y: number }[] = []
    let inside = false
    for (let i = 0; i < count; i++) {
      const point = project({ lat: line.lat[i] ?? 0, lon: line.lon[i] ?? 0 })
      const last = points[points.length - 1]
      if (last && i < count - 1 && Math.abs(point.x - last.x) + Math.abs(point.y - last.y) < 2) continue
      points.push(point)
      inside ||= point.x > -50 && point.y > -50 && point.x < width + 50 && point.y < height + 50
    }
    if (!inside) continue
    context.beginPath()
    points.forEach((point, i) => { if (i === 0) context.moveTo(point.x, point.y); else context.lineTo(point.x, point.y) })
    context.stroke()
  }
  const image = context.getImageData(0, 0, element.width, element.height)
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
watch([shown, () => props.lines], () => { draw() }, { flush: 'post' })

// ---- moving ----
const fingers = new Map<number, { x: number; y: number }>()
const move = ref({ x: 0, y: 0, scale: 1, cx: 0, cy: 0 })
const moving = computed(() => {
  const { x, y, scale, cx, cy } = move.value
  return { transformOrigin: `${String(cx)}px ${String(cy)}px`, transform: `translate(${String(x)}px,${String(y)}px) scale(${String(scale)})` }
})
let start: { x: number; y: number; spread: number } | null = null
function grip(): { x: number; y: number; spread: number } {
  const list = [...fingers.values()]
  const x = list.reduce((sum, finger) => sum + finger.x, 0) / list.length
  const y = list.reduce((sum, finger) => sum + finger.y, 0) / list.length
  return { x, y, spread: list.length > 1 ? Math.hypot((list[0]?.x ?? 0) - (list[1]?.x ?? 0), (list[0]?.y ?? 0) - (list[1]?.y ?? 0)) : 0 }
}
function place(event: PointerEvent): { x: number; y: number } {
  const rect = box.value?.getBoundingClientRect()
  return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }
}
/** Turns the gesture so far into a new view of the map. */
function settle(): void {
  const { x, y, scale, cx, cy } = move.value
  move.value = { x: 0, y: 0, scale: 1, cx: 0, cy: 0 }
  if (Math.abs(x) + Math.abs(y) < 3 && Math.abs(scale - 1) < 0.05) return
  const { center, zoom } = shown.value
  view.value = { zoom, center: panCenter(center, zoom, x, y) }
  const step = Math.round(Math.log2(scale))
  if (step !== 0) zoomBy(step, { x: cx + x, y: cy + y })
}
function down(event: PointerEvent): void {
  if ((event.target as HTMLElement).closest('button')) return
  if (fingers.size > 0) settle()
  fingers.set(event.pointerId, place(event))
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  start = grip()
}
function drag(event: PointerEvent): void {
  if (!start || !fingers.has(event.pointerId)) return
  fingers.set(event.pointerId, place(event))
  const now = grip()
  move.value = { x: now.x - start.x, y: now.y - start.y, scale: start.spread > 0 ? now.spread / start.spread : 1, cx: start.x, cy: start.y }
}
function up(event: PointerEvent): void {
  if (!fingers.delete(event.pointerId)) return
  settle()
  start = fingers.size > 0 ? grip() : null
}
function zoomBy(step: number, focus?: { x: number; y: number }): void {
  const { width, height } = size.value
  const { center, zoom } = shown.value
  const next = Math.min(17, Math.max(5, zoom + step))
  if (next !== zoom) view.value = { zoom: next, center: zoomCenter(center, zoom, next, focus?.x ?? width / 2, focus?.y ?? height / 2, width, height) }
}
let wheeled = 0
function wheel(event: WheelEvent): void {
  // A trackpad sends a stream of small steps: one zoom level at a time.
  if (event.timeStamp - wheeled < 180) return
  wheeled = event.timeStamp
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  zoomBy(event.deltaY < 0 ? 1 : -1, { x: event.clientX - rect.left, y: event.clientY - rect.top })
}

let observer: ResizeObserver | undefined
onMounted(() => {
  const measure = (): void => {
    if (box.value) size.value = { width: box.value.clientWidth || 340, height: box.value.clientHeight || 480 }
  }
  measure()
  draw()
  if (typeof ResizeObserver !== 'undefined' && box.value) {
    observer = new ResizeObserver(measure)
    observer.observe(box.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div
    ref="box"
    class="heat-map"
    data-layout-ignore
    @pointerdown="down"
    @pointermove="drag"
    @pointerup="up"
    @pointercancel="up"
    @wheel.prevent="wheel"
  >
    <div
      class="heat-land"
      :style="moving"
    >
      <img
        v-for="tile in shown.tiles"
        :key="tile.url"
        :src="tile.url"
        alt=""
        referrerpolicy="origin"
        :style="{ left: `${tile.left.toFixed(1)}px`, top: `${tile.top.toFixed(1)}px` }"
      >
      <canvas ref="canvas" />
    </div>
    <div class="heat-buttons">
      <button
        type="button"
        aria-label="Inzoomen"
        @click="zoomBy(1)"
      >
        +
      </button>
      <button
        type="button"
        aria-label="Uitzoomen"
        @click="zoomBy(-1)"
      >
        −
      </button>
    </div>
    <small>© OpenStreetMap</small>
  </div>
</template>

<style scoped>
.heat-map { position: relative; height: min(66vh, 620px); min-height: 360px; margin-inline: calc(var(--gutter, 20px) * -1); overflow: hidden; background: #101a28; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
.heat-land { position: absolute; inset: 0; }
img { position: absolute; width: 256px; height: 256px; filter: grayscale(1) invert(1); opacity: .42; pointer-events: none; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.heat-buttons { position: absolute; right: 12px; bottom: 34px; display: grid; gap: 1px; }
button { width: 44px; height: 44px; padding: 0; border: 0; border-radius: 0; background: var(--bg); color: var(--text); font-size: 1.5rem; line-height: 1; }
small { position: absolute; left: 0; bottom: 0; padding: 2px 8px; background: rgb(0 0 0 / .55); color: #dfe7f1; font-size: .7rem; }
</style>
