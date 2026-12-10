<script setup lang="ts">
/** Checkbox row with a label and an optional hint line. */
const model = defineModel<boolean>({ required: true })
defineProps<{ label: string; hint?: string }>()
</script>

<template>
  <label class="toggle-row"><input
    v-model="model"
    type="checkbox"
  >
    <span>{{ label }}<small v-if="hint">{{ hint }}</small></span></label>
</template>
