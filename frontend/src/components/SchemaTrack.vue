<script setup lang="ts">
/** A schema as one skyline: a bar per training, as high as it is long. Yellow is done, green is next. */
defineProps<{ trainings: { id: string; seconds: number; state: 'done' | 'next' | 'open' }[]; most: number }>()
</script>

<template>
  <div
    class="schema-track"
    aria-hidden="true"
  >
    <i
      v-for="(training, index) in trainings"
      :key="training.id"
      :class="`is-${training.state}`"
      :style="{ height: `${String(24 + (training.seconds / Math.max(1, most)) * 76)}%`, animationDelay: `${String(Math.min(index, 24) * 25)}ms` }"
    />
  </div>
</template>
