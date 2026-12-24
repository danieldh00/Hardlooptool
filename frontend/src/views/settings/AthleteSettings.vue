<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import type { Physique } from '@/api/auth'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { showToast } from '@/composables/useAppState'
import { athleteSex, changePhysique, chooseAthlete } from '@/composables/useAthlete'
import { useSubmit } from '@/composables/useSubmit'
import { session } from '@/session'
import HeightWall from '@/studio/HeightWall.vue'
import { AVERAGE } from '@/studio/stature'

/** Settings > "Jouw atleet": who the athlete is. Stored with the account, everything but man or woman is optional. */
const user = session.user
const athlete = ref(user?.athlete ?? undefined)
const height = ref(user?.heightCm ?? Math.round(AVERAGE[athleteSex.value] * 100))
const inseam = ref<string | number>(user?.inseamCm ?? '')
const birthYear = ref<string | number>(user?.birthYear ?? '')
const weight = ref<string | number>(user?.weightKg ?? '')
const { busy, error, run } = useSubmit()

const whole = (value: string | number): number | null => (value === '' ? null : Math.round(Number(value)))
/** While typing the first digit the legs must not jump. */
const drawnInseam = computed(() => {
  const value = whole(inseam.value)
  return value !== null && value >= 50 && value <= 115 ? value : null
})

watch(athlete, (value) => {
  if (value) void run(() => chooseAthlete(value))
})

function save(): void {
  const physique: Partial<Physique> = { heightCm: height.value, inseamCm: whole(inseam.value), birthYear: whole(birthYear.value), weightKg: whole(weight.value) }
  void run(async () => {
    await changePhysique(physique)
    showToast('Opgeslagen')
  })
}
</script>

<template>
  <div class="athlete-kind">
    <ListRow
      v-for="option in [{ id: 'male', label: 'Man' }, { id: 'female', label: 'Vrouw' }]"
      :key="option.id"
      v-model="athlete"
      type="radio"
      name="athlete"
      :value="option.id"
      :label="option.label"
    />
  </div>
  <form @submit.prevent="save">
    <HeightWall
      v-model="height"
      :inseam="drawnInseam"
    />
    <FormField
      v-model="inseam"
      label="Beenlengte in cm (mag leeg)"
      name="inseam"
      type="number"
      inputmode="numeric"
      min="50"
      max="115"
    />
    <HintText>De binnenkant van je been, van kruis tot vloer. Je atleet krijgt dan jouw verhouding.</HintText>
    <FormField
      v-model="birthYear"
      label="Geboortejaar (mag leeg)"
      name="birthYear"
      type="number"
      inputmode="numeric"
      min="1920"
      :max="new Date().getFullYear() - 5"
    />
    <HintText>De Coach schat hiermee je maximale hartslag.</HintText>
    <FormField
      v-model="weight"
      label="Gewicht in kg (mag leeg)"
      name="weight"
      type="number"
      inputmode="numeric"
      min="30"
      max="250"
    />
    <HintText>Voor de calorieën per training. Heeft Strava een waarde, dan gaat die voor.</HintText>
    <HintText v-if="error">
      {{ error }}
    </HintText>
    <AppButton
      variant="primary"
      type="submit"
      :disabled="busy"
    >
      Opslaan
    </AppButton>
  </form>
</template>
