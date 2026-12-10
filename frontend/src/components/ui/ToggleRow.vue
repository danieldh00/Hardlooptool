<script setup lang="ts">
/** Checkbox row with a label (or the default slot for rich content) and an optional hint line; attributes go to the checkbox. */
defineOptions({ inheritAttrs: false })
const model = defineModel<boolean>({ required: true })
defineProps<{ label?: string; hint?: string }>()
</script>

<template>
  <label class="toggle-row"><input
    v-bind="$attrs"
    v-model="model"
    type="checkbox"
  >
    <span><slot>{{ label }}</slot><small v-if="hint">{{ hint }}</small></span></label>
</template>
