<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { useMapGestures } from '@/composables/useMapGestures'
import { mapView, type LatLon, type ViewState } from '@/domain/routeplan'
import type { Paint } from '@/views/insight/ground'

/** A dark map with a drawing on it. Drag, pinch, scroll or use the buttons. */
const props = defineProps<{ paint: Paint; /** Points that must be in view at first. */ fit: LatLon[] }>()

const box = useTemplateRef<HTMLElement>('box')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = ref({ width: 340, height: 480 })
const view = ref<ViewState | null>(null)
// By the places themselves: the same place can come in a new list, and must not move the map.
watch(() => props.fit.map(({ lat, lon }) => `${String(lat)},${String(lon)}`).join(' '), () => (view.value = null))
const shown = computed(() => mapView(props.fit, size.value.width, size.value.height, view.value))

// ---- drawing ----
/** Runs `paint` on the canvas in CSS pixels; `clear` starts from an empty one. */
function draw(paint: Paint, clear: boolean): void {
  const element = canvas.value
  const context = element?.getContext('2d', { willReadFrequently: true })
  if (!element || !context) return
  const { width, height } = size.value
  if (clear) {
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
    context.scale(ratio, ratio)
    context.lineCap = 'round'
    context.lineJoin = 'round'
  }
  paint(context, { project: shown.value.project, zoom: shown.value.zoom, width, height })
}
watch([shown, () => props.paint], () => { draw(props.paint, true) }, { flush: 'post' })
/** Draws on top of what is there, for a picture that grows. */
defineExpose({ add: (paint: Paint): void => { draw(paint, false) }, redraw: (): void => { draw(props.paint, true) } })

// ---- moving ----
const { moving, handlers, zoomBy } = useMapGestures({
  shown: () => shown.value,
  size: () => size.value,
  minZoom: 5,
  maxZoom: () => 17,
  change: (next) => { view.value = next },
})

let observer: ResizeObserver | undefined
onMounted(() => {
  const measure = (): void => {
    if (box.value) size.value = { width: box.value.clientWidth || 340, height: box.value.clientHeight || 480 }
  }
  measure()
  draw(props.paint, true)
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
    v-on="handlers"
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
