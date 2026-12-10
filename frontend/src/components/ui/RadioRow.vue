<script setup lang="ts">
/** Radio row with a label and a hint line; all rows of one group share `name` and the model. */
const model = defineModel<string>({ required: true })
defineProps<{ name: string; value: string; label: string; hint?: string }>()
</script>

<template>
  <label class="radio-row"><input
    v-model="model"
    type="radio"
    :name="name"
    :value="value"
  >
    <span>{{ label }}<small v-if="hint">{{ hint }}</small></span></label>
</template>
