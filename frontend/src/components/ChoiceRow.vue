<script setup lang="ts" generic="T extends string | number">
/** A few choices next to each other, for a period or a measure. Looks like the row of sports. */
defineProps<{ options: { value: T; label: string }[]; label: string }>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <div
    class="sport-filter"
    role="group"
    :aria-label="label"
    data-layout-scroll-x
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :aria-pressed="model === option.value"
      @click="model = option.value"
    >
      {{ option.label }}
    </button>
  </div>
</template>
