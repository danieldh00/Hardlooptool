<script setup lang="ts">
/** Big number with a label (and optional unit): Home, Coach, progress and the run screen. */
withDefaults(defineProps<{ value: string | number; label: string; unit?: string; size?: 'normal' | 'large' }>(), { unit: undefined, size: 'normal' })
</script>

<template>
  <div
    class="stat-tile"
    :class="size"
  >
    <b class="num">{{ value }}<small v-if="unit">{{ unit }}</small></b>
    <span class="muted small">{{ label }}</span>
  </div>
</template>
