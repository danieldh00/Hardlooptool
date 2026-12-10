<script setup lang="ts">
import { RouterLink } from 'vue-router'

import HintText from '@/components/ui/HintText.vue'

/** Distance (km) and average heart rate fields, optional, for records and tempo at equal heart rate. */
const distance = defineModel<string>('distance', { required: true })
const avgHr = defineModel<string>('avgHr', { required: true })
</script>

<template>
  <div class="field-row">
    <label class="field">Afstand (km)
      <input
        v-model="distance"
        name="distance"
        type="text"
        inputmode="decimal"
        placeholder="bijv. 5,2"
      >
    </label>
    <label class="field">Gem. hartslag
      <input
        v-model="avgHr"
        name="avgHr"
        type="number"
        inputmode="numeric"
        min="60"
        max="230"
        placeholder="bijv. 148"
      >
    </label>
  </div>
  <HintText>
    Optioneel, van je horloge. Hiermee zie je records, je voorspelde 5 km-tijd en je tempo bij gelijke hartslag onder <RouterLink to="/progress">Progressie</RouterLink>.
  </HintText>
</template>
