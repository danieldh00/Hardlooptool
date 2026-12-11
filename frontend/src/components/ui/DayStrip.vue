<script setup lang="ts">
/** Week strip: one cell per day with a state (`done`, `planned`, `today` or none). */
export interface StripDay {
  /** ISO day, used as key. */
  day: string
  label: string
  text: string
  state?: 'done' | 'planned' | 'today'
}
defineProps<{ days: StripDay[] }>()
</script>

<template>
  <div
    class="day-strip"
    role="list"
  >
    <div
      v-for="item in days"
      :key="item.day"
      class="day-cell"
      :class="item.state ? `day-${item.state}` : undefined"
      role="listitem"
    >
      <span class="muted small">{{ item.label }}</span>
      <b>{{ item.text }}</b>
    </div>
  </div>
</template>
