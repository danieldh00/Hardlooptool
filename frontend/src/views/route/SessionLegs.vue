<script setup lang="ts">
import { computed } from 'vue'

import { describeLeg, type PlacedLeg, type SessionRoute } from '@/domain/session-route'
import { formatDistance, KINDS, type Kind } from '@/domain/workout'
import { numberedLegs } from '@/views/route/session-lines'

/** What the road is like during each numbered step of the training; a tap shows that stretch on the map. */
const props = defineProps<{ route: SessionRoute }>()
const emit = defineEmits<{ show: [leg: PlacedLeg] }>()

const legs = computed(() => numberedLegs(props.route.legs))
const kinds = computed(() => (Object.keys(KINDS) as Kind[]).filter((kind) => props.route.legs.some((leg) => leg.kind === kind && leg.to > leg.from)))
const round = (meters: number): string => formatDistance(Math.round(meters / 10) * 10)
const km = (meters: number): string => (meters / 1000).toFixed(1).replace('.', ',')
const spare = computed(() => {
  const meters = Math.round(props.route.spare / 10) * 10
  if (Math.abs(meters) < 50) return 'Het rondje is precies zo lang als je training.'
  return meters > 0 ? `Het rondje is ${round(meters)} langer dan je training: het laatste stuk loop je rustig door naar huis.` : `Het rondje is ${round(-meters)} korter dan je training: je laatste stap eindigt eerder thuis.`
})
</script>

<template>
  <ul class="route-legend">
    <li
      v-for="kind in kinds"
      :key="kind"
    >
      <i :style="{ background: KINDS[kind].color }" />{{ KINDS[kind].label }}
    </li>
  </ul>
  <ol class="route-legs">
    <li
      v-for="(leg, index) in legs"
      :key="index"
    >
      <button
        type="button"
        @click="emit('show', leg)"
      >
        <b>{{ index + 1 }}</b>
        <span>{{ round(leg.to - leg.from) }} {{ KINDS[leg.kind].label.toLowerCase() }}<small>na {{ km(leg.from) }} km</small></span>
        <em>{{ describeLeg(leg) }}</em>
      </button>
    </li>
  </ol>
  <p class="route-goal">
    {{ spare }}
  </p>
</template>
