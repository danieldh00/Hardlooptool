<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

import type { ViewState } from '@/domain/routeplan'
import type { SessionRoute } from '@/domain/session-route'
import RouteMap from '@/views/route/RouteMap.vue'
import { sessionParts, sessionPins } from '@/views/route/session-lines'

/** The route kept with a training, shown on its start screen. */
defineProps<{ route: SessionRoute }>()

const box = ref<HTMLElement | null>(null)
const width = ref(340)
const big = ref(false)
const view = ref<ViewState | null>(null)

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
  <div ref="box">
    <RouteMap
      v-model:view="view"
      :route="route"
      :parts="sessionParts(route.legs)"
      :pins="sessionPins(route.legs)"
      :width="width"
      :height="big ? 460 : 280"
      :big="big"
      @toggle-big="big = !big"
    />
  </div>
</template>
