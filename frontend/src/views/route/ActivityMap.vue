<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import type { LatLon, ViewState } from '@/domain/routeplan'
import RouteMap from '@/views/route/RouteMap.vue'

/** GPS track of one activity on the OSM map; opens by itself with the whole track in view. `part` stands out on top of it. */
const props = defineProps<{ track: [number, number][]; mark?: [number, number] | null; part?: [number, number][] | null }>()

const MAX_POINTS = 1500
const box = ref<HTMLElement | null>(null)
const width = ref(340)
const big = ref(false)
const view = ref<ViewState | null>(null)

const points = computed<LatLon[]>(() => {
  const step = Math.max(1, Math.ceil(props.track.length / MAX_POINTS))
  const out: LatLon[] = []
  for (let i = 0; i < props.track.length; i += step) {
    const [lat, lon] = props.track[i] as [number, number]
    out.push({ lat, lon })
  }
  const last = props.track[props.track.length - 1]
  if (last && (step > 1 || out.length === 0)) out.push({ lat: last[0], lon: last[1] })
  return out
})
const route = computed(() => ({ points: points.value, segments: [{ lit: 'yes' as const, points: points.value }], doubled: [] }))
const height = computed(() => (big.value ? Math.max(320, Math.round(window.innerHeight * 0.65)) : 280))

function measure(): void {
  width.value = box.value?.clientWidth || 340
}
onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => { window.removeEventListener('resize', measure) })
</script>

<template>
  <div
    ref="box"
    class="activity-map"
  >
    <RouteMap
      v-model:view="view"
      :route="route"
      :width="width"
      :height="height"
      :big="big"
      :mark="mark ? { lat: mark[0], lon: mark[1] } : null"
      :part="part?.map(([lat, lon]) => ({ lat, lon }))"
      color="#2563eb"
      @toggle-big="big = !big"
    />
  </div>
</template>
