<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import { KEPT_ZOOM, tileKey } from '@/domain/kept-routes'
import { type LatLon, mapView, panCenter, type Route, type ViewState, zoomCenter } from '@/domain/routeplan'

/** OSM tile map with the route drawn per lighting class, or per step of a training (`parts`, with numbered `pins`), and one `part` of it highlighted; drag, wheel and buttons change the shown view. */
const props = defineProps<{ route: Pick<Route, 'points' | 'segments' | 'doubled'>; width: number; height: number; big: boolean; color?: string; mark?: LatLon | null; parts?: { color: string; points: LatLon[]; width?: number }[] | undefined; /** People at one moment, with their name beside the dot. The parts are then their own routes. */ runners?: (LatLon & { color: string; text: string; above: boolean })[]; pins?: (LatLon & { text: string })[] | undefined; kept?: Record<string, string> | null; part?: LatLon[] }>()
const view = defineModel<ViewState | null>('view', { required: true })
const emit = defineEmits<{ toggleBig: [] }>()

const COLORS = { yes: '#16a34a', assumed: '#f59e0b', dark: '#ef4444' } as const

const shown = computed(() => mapView(props.route.points, props.width, props.height, view.value))
/** The kept map when it covers the view, or when there is no internet; otherwise OpenStreetMap. Never a mix of the two. */
const useKept = computed(() => {
  const { kept } = props
  return Boolean(kept) && (!navigator.onLine || shown.value.tiles.every((tile) => kept?.[tileKey(tile.url)]))
})
const tiles = computed(() => (useKept.value ? shown.value.tiles.flatMap((tile) => { const own = props.kept?.[tileKey(tile.url)]; return own ? [{ ...tile, own }] : [] }) : shown.value.tiles.map((tile) => ({ ...tile, own: tile.url }))))
const strokeWidth = computed(() => (shown.value.zoom >= 15 ? 7 : 5))
const doubled = computed(() =>
  props.route.doubled.map(([from, to]) => ({ a: shown.value.project(from), b: shown.value.project(to) })),
)
const path = (points: LatLon[]): string => points.map((point) => { const q = shown.value.project(point); return `${q.x.toFixed(1)},${q.y.toFixed(1)}` }).join(' ')
const lines = computed(() =>
  (props.parts ?? props.route.segments.map((segment) => ({ color: props.color ?? COLORS[segment.lit], width: undefined, points: segment.points }))).map((part) => ({ color: part.color, width: part.width, points: path(part.points) })),
)
/** Light step colours need a dark edge to stand out on the light map. */
const edge = computed(() => (props.parts && !props.runners ? path(props.route.points) : ''))
const numbers = computed(() => (props.pins ?? []).map((pin) => ({ ...shown.value.project(pin), text: pin.text })))
const people = computed(() => (props.runners ?? []).map((runner) => ({ ...runner, ...shown.value.project(runner) })))
const partLine = computed(() => path(props.part ?? []))
const marked = computed(() => (props.mark ? shown.value.project(props.mark) : null))
const first = computed(() => shown.value.project(props.route.points[0] ?? { lat: 0, lon: 0 }))

function zoom(step: number, focus?: { x: number; y: number }): void {
  if (step === 0) {
    view.value = null
    return
  }
  const current = shown.value
  const next = Math.min(props.kept && !navigator.onLine ? KEPT_ZOOM : 19, Math.max(3, current.zoom + step))
  view.value = {
    zoom: next,
    center: zoomCenter(current.center, current.zoom, next, focus?.x ?? props.width / 2, focus?.y ?? props.height / 2, props.width, props.height),
  }
}

const drag = ref<{ x: number; y: number; dx: number; dy: number } | null>(null)
const shift = computed(() => (drag.value ? `translate(${String(drag.value.dx)}px,${String(drag.value.dy)}px)` : undefined))

function down(event: PointerEvent): void {
  if ((event.target as HTMLElement).closest('button')) return
  drag.value = { x: event.clientX, y: event.clientY, dx: 0, dy: 0 }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function move(event: PointerEvent): void {
  if (!drag.value) return
  drag.value.dx = event.clientX - drag.value.x
  drag.value.dy = event.clientY - drag.value.y
}
function end(): void {
  const d = drag.value
  drag.value = null
  if (!d || Math.abs(d.dx) + Math.abs(d.dy) < 3) return
  const current = shown.value
  view.value = { zoom: current.zoom, center: panCenter(current.center, current.zoom, d.dx, d.dy) }
}
function wheel(event: WheelEvent): void {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  zoom(event.deltaY < 0 ? 1 : -1, { x: event.clientX - rect.left, y: event.clientY - rect.top })
}
</script>

<template>
  <div
    class="route-map"
    :style="{ touchAction: 'none', cursor: 'grab', position: 'relative', width: `${String(width)}px`, height: `${String(height)}px`, overflow: 'hidden', borderRadius: '12px', background: '#e5e7eb', margin: '10px 0 4px' }"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="end"
    @pointercancel="end"
    @wheel.prevent="wheel"
  >
    <div :style="{ position: 'absolute', inset: 0, transform: shift }">
      <img
        v-for="tile in tiles"
        :key="tile.url"
        :src="tile.own"
        alt=""
        referrerpolicy="origin"
        :style="{ position: 'absolute', left: `${tile.left.toFixed(1)}px`, top: `${tile.top.toFixed(1)}px`, width: '256px', height: '256px' }"
      >
      <svg
        :width="width"
        :height="height"
        style="position:absolute;left:0;top:0"
      >
        <line
          v-for="(pair, index) in doubled"
          :key="`d${String(index)}`"
          :x1="pair.a.x.toFixed(1)"
          :y1="pair.a.y.toFixed(1)"
          :x2="pair.b.x.toFixed(1)"
          :y2="pair.b.y.toFixed(1)"
          stroke="#4aa8ff"
          :stroke-width="strokeWidth + 4"
          stroke-linecap="round"
          opacity=".85"
        />
        <polyline
          v-if="edge"
          fill="none"
          stroke="#0f2036"
          :stroke-width="strokeWidth + 4"
          stroke-linecap="round"
          stroke-linejoin="round"
          :points="edge"
        />
        <polyline
          v-for="(line, index) in lines"
          :key="`l${String(index)}`"
          fill="none"
          :stroke="line.color"
          :stroke-width="line.width ?? strokeWidth"
          stroke-linecap="round"
          stroke-linejoin="round"
          :points="line.points"
        />
        <polyline
          v-if="partLine"
          class="route-part"
          fill="none"
          stroke="#e4552d"
          :stroke-width="strokeWidth + 3"
          stroke-linecap="round"
          stroke-linejoin="round"
          :points="partLine"
        />
        <circle
          :cx="first.x.toFixed(1)"
          :cy="first.y.toFixed(1)"
          r="8"
          fill="#fff"
          stroke="#111"
          stroke-width="3"
        />
        <g
          v-for="pin in numbers"
          :key="pin.text"
          class="route-pin"
        >
          <circle
            :cx="pin.x.toFixed(1)"
            :cy="pin.y.toFixed(1)"
            r="9"
            fill="#0f2036"
            stroke="#fff"
            stroke-width="1.5"
          />
          <text
            :x="pin.x.toFixed(1)"
            :y="(pin.y + 4).toFixed(1)"
            fill="#fff"
            font-size="11"
            font-weight="700"
            text-anchor="middle"
          >{{ pin.text }}</text>
        </g>
        <g
          v-for="person in people"
          :key="person.text"
          class="route-runner"
        >
          <circle
            :cx="person.x.toFixed(1)"
            :cy="person.y.toFixed(1)"
            r="9"
            :fill="person.color"
            stroke="#fff"
            stroke-width="3"
          />
          <text
            :x="person.x.toFixed(1)"
            :y="(person.y + (person.above ? -16 : 28)).toFixed(1)"
            fill="#0f2036"
            stroke="#fff"
            stroke-width="4"
            paint-order="stroke"
            font-size="15"
            font-weight="700"
            text-anchor="middle"
          >{{ person.text }}</text>
        </g>
        <circle
          v-if="marked"
          class="route-mark"
          :cx="marked.x.toFixed(1)"
          :cy="marked.y.toFixed(1)"
          r="9"
          fill="#fb923c"
          stroke="#fff"
          stroke-width="3"
        />
      </svg>
    </div>
    <div style="position:absolute;left:6px;top:6px;display:flex;flex-direction:column;gap:4px">
      <AppButton
        size="small"
        aria-label="Inzoomen"
        @click="zoom(1)"
      >
        ＋
      </AppButton>
      <AppButton
        size="small"
        aria-label="Uitzoomen"
        @click="zoom(-1)"
      >
        －
      </AppButton>
      <AppButton
        size="small"
        aria-label="Hele route"
        @click="zoom(0)"
      >
        ⤢
      </AppButton>
      <AppButton
        size="small"
        :aria-label="big ? 'Kleiner' : 'Groter'"
        @click="emit('toggleBig')"
      >
        <AppIcon :name="big ? 'shrink' : 'expand'" />
      </AppButton>
    </div>
    <span style="position:absolute;right:4px;bottom:2px;font-size:10px;background:rgba(255,255,255,.8);color:#111;padding:0 4px;border-radius:4px">{{ useKept ? 'Kaart: Kadaster, PDOK (CC BY 4.0)' : '© OpenStreetMap' }}</span>
  </div>
</template>
