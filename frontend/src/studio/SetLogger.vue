<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { formatKg } from '@/domain/strength'
import type { StrengthSet } from '@/domain/types'

/** One set during a live strength training: big buttons, filled in with your previous set, saved with one tap. */
const props = defineProps<{ exercise: string; number: number; of: number; start: StrengthSet | null; saved: StrengthSet | null }>()
const emit = defineEmits<{ save: [set: StrengthSet] }>()

const reps = ref(10)
const kg = ref(0)
watch(
  () => [props.exercise, props.number],
  () => {
    const from = props.saved ?? props.start
    reps.value = from?.reps ?? 10
    kg.value = from?.kg ?? 0
  },
  { immediate: true },
)
const done = computed(() => props.saved?.reps === reps.value && (props.saved.kg ?? 0) === kg.value)
// Light weights go up in small steps, heavy ones in plates.
const stepKg = (up: boolean): number => (kg.value < (up ? 10 : 10.5) ? 1 : 2.5)
function change(what: 'reps' | 'kg', up: boolean): void {
  if (what === 'reps') reps.value = Math.min(1000, Math.max(1, reps.value + (up ? 1 : -1)))
  else kg.value = Math.min(1000, Math.max(0, kg.value + (up ? 1 : -1) * stepKg(up)))
  if (props.saved) save()
}
function save(): void {
  emit('save', { exercise: props.exercise, reps: reps.value, kg: kg.value || null })
}
</script>

<template>
  <div class="set-logger">
    <p>{{ exercise }}, set {{ number }} van {{ of }}</p>
    <div>
      <span class="set-dial">
        <button
          type="button"
          aria-label="Eén herhaling minder"
          @click="change('reps', false)"
        >−</button>
        <output><strong>{{ reps }}</strong> keer</output>
        <button
          type="button"
          aria-label="Eén herhaling meer"
          @click="change('reps', true)"
        >+</button>
      </span>
      <span class="set-dial">
        <button
          type="button"
          aria-label="Lichter"
          @click="change('kg', false)"
        >−</button>
        <output><strong>{{ kg ? formatKg(kg).replace(' kg', '') : '0' }}</strong> kg</output>
        <button
          type="button"
          aria-label="Zwaarder"
          @click="change('kg', true)"
        >+</button>
      </span>
    </div>
    <button
      type="button"
      class="set-save"
      :class="{ saved: done }"
      @click="save"
    >
      {{ done ? 'Set bewaard' : 'Set bewaren' }}
    </button>
  </div>
</template>
