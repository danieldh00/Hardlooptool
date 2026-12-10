<script setup lang="ts">
/** Labelled input; extra attributes (type, min, max, name, placeholder, inputmode, ...) go to the `<input>`. */
defineOptions({ inheritAttrs: false })
const model = defineModel<string | number>({ required: true })
defineProps<{ label: string; labelClass?: string; error?: string }>()
</script>

<template>
  <label :class="['field', labelClass]">{{ label }}
    <input
      v-bind="$attrs"
      v-model="model"
    >
    <span
      v-if="error"
      class="warning small"
    >{{ error }}</span>
  </label>
</template>
