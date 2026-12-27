<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import { fetchPersonWorkouts, type PersonWorkout } from '@/api/people'
import AppButton from '@/components/ui/AppButton.vue'
import { trainedTogether } from '@/domain/together'
import type { Run } from '@/domain/types'

/** From a training to the same one with both runners, when someone with an Apple Watch trained along. */
const props = defineProps<{ run: Run }>()

const workouts = ref<PersonWorkout[]>([])
const match = ref<PersonWorkout | null>(null)
function find(): void {
  match.value = workouts.value.find((workout) => trainedTogether(workout, [props.run]) !== null) ?? null
}
watch(() => props.run, find)
onMounted(async () => {
  try {
    workouts.value = await fetchPersonWorkouts()
    find()
  } catch {
    // Extra: without it the training itself is still complete.
  }
})
</script>

<template>
  <AppButton
    v-if="match"
    class="together-link"
    :to="`/samen/${match.id}`"
  >
    Bekijk jullie samen
  </AppButton>
</template>

<style scoped>
.together-link { margin: 0 0 18px; }
</style>
