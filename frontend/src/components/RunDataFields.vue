<script setup lang="ts">
import { RouterLink } from 'vue-router'

import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import { hasDistance, type SportKind } from '@/domain/sport'

/** Distance (km) and average heart rate fields, optional, for records and tempo at equal heart rate. */
withDefaults(defineProps<{ sport?: SportKind }>(), { sport: 'run' })
const distance = defineModel<string>('distance', { required: true })
const avgHr = defineModel<string>('avgHr', { required: true })
</script>

<template>
  <div class="field-row">
    <FormField
      v-if="hasDistance(sport)"
      v-model="distance"
      label="Afstand (km)"
      name="distance"
      type="text"
      inputmode="decimal"
      placeholder="bijv. 5,2"
    />
    <FormField
      v-model="avgHr"
      label="Gem. hartslag"
        name="avgHr"
        type="number"
        inputmode="numeric"
        min="60"
        max="230"
        placeholder="bijv. 148"
      />
  </div>
  <HintText v-if="sport === 'run'">
    Optioneel, van je horloge. Hiermee zie je records, je voorspelde 5 km-tijd en je tempo bij gelijke hartslag onder <RouterLink to="/progress">Progressie</RouterLink>.
  </HintText>
</template>
