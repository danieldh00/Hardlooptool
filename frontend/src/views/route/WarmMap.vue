<script setup lang="ts">
import { computed } from 'vue'

import type { Coverage } from '@/api/roads'
import HintText from '@/components/ui/HintText.vue'
import { circleBounds, type LatLon, mapView } from '@/domain/routeplan'

/**
 * Small map of the area to preload: the circle that will be downloaded (dashed) over the tiles that are already in the
 * server cache (green), so it is visible that a new area extends what is there.
 */
const props = defineProps<{ center: LatLon; radiusKm: number; coverage: Coverage | null; width: number; height: number }>()

const radius = computed(() => props.radiusKm * 1000)
const shown = computed(() => mapView(circleBounds(props.center, radius.value), props.width, props.height))
const middle = computed(() => shown.value.project(props.center))
const radiusPx = computed(() => {
  const edge = shown.value.project({ lat: props.center.lat + radius.value / 111_320, lon: props.center.lon })
  return Math.abs(middle.value.y - edge.y)
})
const cells = computed(() => {
  const c = props.coverage
  if (!c) return []
  return c.tiles.map(([x, y]) => {
    const a = shown.value.project({ lat: (y + 1) * c.tileLat, lon: x * c.tileLon })
    const b = shown.value.project({ lat: y * c.tileLat, lon: (x + 1) * c.tileLon })
    return { key: `${String(x)}:${String(y)}`, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
  })
})
const legend = computed(() => {
  if (!props.coverage) return 'Geladen gebied wordt opgehaald…'
  return props.coverage.tiles.length === 0 ? 'Hier is nog niets geladen.' : 'Groen: al geladen. Een nieuw gebied komt erbij, het oude blijft.'
})
</script>

<template>
  <div>
    <div
      class="warm-map"
    :style="{ position: 'relative', width: `${String(width)}px`, height: `${String(height)}px`, overflow: 'hidden', borderRadius: '12px', background: '#e5e7eb', margin: '10px 0 4px' }"
  >
    <img
      v-for="tile in shown.tiles"
      :key="tile.url"
      :src="tile.url"
      alt=""
      referrerpolicy="origin"
      :style="{ position: 'absolute', left: `${tile.left.toFixed(1)}px`, top: `${tile.top.toFixed(1)}px`, width: '256px', height: '256px' }"
    >
    <svg
      :width="width"
      :height="height"
      style="position:absolute;left:0;top:0"
      role="img"
      :aria-label="`Gebied van ${String(radiusKm)} km rond het startpunt. ${legend}`"
    >
      <rect
        v-for="cell in cells"
        :key="cell.key"
        class="warm-cell"
        :x="cell.x.toFixed(1)"
        :y="cell.y.toFixed(1)"
        :width="cell.w.toFixed(1)"
        :height="cell.h.toFixed(1)"
        fill="#16a34a"
        fill-opacity=".28"
        stroke="#15803d"
        stroke-opacity=".35"
        stroke-width="1"
      />
      <circle
        class="warm-radius"
        :cx="middle.x.toFixed(1)"
        :cy="middle.y.toFixed(1)"
        :r="radiusPx.toFixed(1)"
        fill="#2563eb"
        fill-opacity=".06"
        stroke="#1d4ed8"
        stroke-width="3"
        stroke-dasharray="8 6"
      />
      <circle
        :cx="middle.x.toFixed(1)"
        :cy="middle.y.toFixed(1)"
        r="6"
        fill="#fff"
        stroke="#111"
        stroke-width="3"
      />
    </svg>
    <span style="position:absolute;right:4px;bottom:2px;font-size:10px;background:rgba(255,255,255,.8);color:#111;padding:0 4px;border-radius:4px">© OpenStreetMap</span>
    </div>
    <HintText class="warm-legend">
      {{ legend }}
    </HintText>
  </div>
</template>
