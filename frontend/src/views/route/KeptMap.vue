<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

import { showToast } from '@/composables/useAppState'
import { type KeptTiles, keptTiles } from '@/domain/kept-routes'
import type { LatLon, Route, ViewState } from '@/domain/routeplan'
import type { SessionRoute } from '@/domain/session-route'
import RouteMap from '@/views/route/RouteMap.vue'
import { sessionParts, sessionPins } from '@/views/route/session-lines'

/** A saved route, with its own map when there is no internet, and where you are now. */
const props = defineProps<{ route: Route | SessionRoute; keptAs: string }>()

const box = ref<HTMLElement | null>(null)
const width = ref(340)
const big = ref(false)
const view = ref<ViewState | null>(null)
const tiles = shallowRef<KeptTiles | null>(null)
const legs = computed(() => ('legs' in props.route ? props.route.legs : null))

function measure(): void {
  width.value = box.value?.clientWidth || 340
}

const place = ref<LatLon | null>(null)
let watching: number | null = null
const located = ref(false)
function stop(): void {
  if (watching !== null) navigator.geolocation.clearWatch(watching)
  watching = null
  located.value = false
  place.value = null
}
function locate(): void {
  if (watching !== null) {
    stop()
    return
  }
  if (!('geolocation' in navigator)) {
    showToast('Dit toestel geeft geen locatie')
    return
  }
  located.value = true
  watching = navigator.geolocation.watchPosition(
    ({ coords }) => {
      const first = place.value === null
      place.value = { lat: coords.latitude, lon: coords.longitude }
      if (first) view.value = { center: place.value, zoom: 15 }
    },
    ({ code }) => {
      // Losing the signal for a moment is normal under trees; the last place stays on the map.
      if (code !== 1 && place.value) return
      stop()
      showToast(code === 1 ? 'Geef de app toestemming voor je locatie' : 'Je locatie is nu niet te vinden')
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 },
  )
}

onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
  void keptTiles(props.keptAs).then((found) => { tiles.value = found })
})
onBeforeUnmount(() => {
  stop()
  window.removeEventListener('resize', measure)
})
</script>

<template>
  <div
    ref="box"
    class="kept-map"
  >
    <RouteMap
      v-model:view="view"
      :route="route"
      :parts="legs ? sessionParts(legs) : undefined"
      :pins="legs ? sessionPins(legs) : undefined"
      :kept="tiles"
      :mark="place"
      :width="width"
      :height="big ? 460 : 280"
      :big="big"
      @toggle-big="big = !big"
    />
    <button
      type="button"
      class="quiet"
      :aria-pressed="located"
      @click="locate"
    >
      {{ located ? 'Locatie uit' : 'Waar ben ik' }}
    </button>
  </div>
</template>
