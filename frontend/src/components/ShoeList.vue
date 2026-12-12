<script setup lang="ts">
import { computed } from 'vue'

import type { Shoe } from '@/api/strava'

/** Shoes with their kilometres; replace around 600 km, certainly at 800 km. */
const props = defineProps<{ shoes: Shoe[] }>()

function state(km: number): { icon: string; text: string } {
  return km >= 800 ? { icon: 'bad', text: 'vervangen' } : km >= 600 ? { icon: 'warn', text: 'binnenkort vervangen' } : { icon: 'ok', text: '' }
}

const rows = computed(() =>
  props.shoes
    .filter((shoe) => !shoe.retired)
    .map((shoe) => {
      const km = Math.round(shoe.distance / 1000)
      return { key: shoe.id ?? shoe.name, name: shoe.name, primary: shoe.primary === true, km, ...state(km) }
    }),
)
</script>

<template>
  <ul
    v-if="rows.length"
    class="shoes"
  >
    <li
      v-for="row in rows"
      :key="row.key"
    >
      <span><i :class="['shoe-dot', row.icon]" /> {{ row.name }}<template v-if="row.primary">{{ ' ' }}<small class="muted">(standaard)</small></template></span>
      <span>{{ row.km }} km<template v-if="row.text"> · {{ row.text }}</template></span>
    </li>
  </ul>
</template>
