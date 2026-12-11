<script setup lang="ts">
/** Proportional bar of training steps (warm-up, fast, recovery, ...); colours come from the step kind. */
withDefaults(defineProps<{ segments: { flex: number; color: string }[]; size?: 'normal' | 'large' }>(), { size: 'normal' })
</script>

<template>
  <div
    class="segment-bar"
    :class="size"
    aria-hidden="true"
  >
    <i
      v-for="(segment, index) in segments"
      :key="index"
      :style="{ flex: segment.flex, background: segment.color }"
    />
  </div>
</template>
