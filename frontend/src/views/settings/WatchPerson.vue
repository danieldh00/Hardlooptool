<script setup lang="ts">
import { ref } from 'vue'

import type { WatchFeed } from '@/api/people'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'

type Other = NonNullable<WatchFeed['other']>

/** What the app has to know about the other person whose trainings come in, filled in by who set up the Watch. */
const props = defineProps<{ person: Other; busy: boolean }>()
const emit = defineEmits<{ save: [details: Pick<Other, 'athlete' | 'birthYear'>] }>()

const athlete = ref<string | number | null>(props.person.athlete ?? '')
const birthYear = ref<string | number>(props.person.birthYear ?? '')

function save(): void {
  emit('save', {
    athlete: athlete.value === 'male' || athlete.value === 'female' ? athlete.value : null,
    birthYear: birthYear.value === '' ? null : Math.round(Number(birthYear.value)),
  })
}
</script>

<template>
  <form @submit.prevent="save">
    <h2>Over {{ person.name }}</h2>
    <SelectField
      v-model="athlete"
      label="Getekend als"
      name="athlete"
      :options="[{ value: '', label: 'Nog niet gekozen' }, { value: 'female', label: 'Vrouw' }, { value: 'male', label: 'Man' }]"
    />
    <FormField
      v-model="birthYear"
      label="Geboortejaar (mag leeg)"
      name="birthYear"
      type="number"
      inputmode="numeric"
      min="1920"
      :max="new Date().getFullYear() - 5"
    />
    <HintText>Hieruit volgt de maximale hartslag, en daarmee hoe zwaar een training voor {{ person.name }} was.</HintText>
    <AppButton
      type="submit"
      :disabled="busy"
    >
      Opslaan
    </AppButton>
  </form>
</template>

<style scoped>
h2 { margin: 34px 0 8px; }
</style>
