<script setup lang="ts" generic="T extends boolean | string = boolean | string">
import { RouterLink } from 'vue-router'

import AppIcon from '@/components/ui/AppIcon.vue'

/**
 * The one list row. Three kinds:
 * - `to` (+ icon, title, hint): link row with chevron (settings hub)
 * - `type="checkbox"`: toggle row, `v-model` is a boolean; attributes go to the input
 * - `type="radio"`: radio row, `v-model` is the chosen value, rows of one group share `name`
 * Checkbox and radio rows take a `label` (or the default slot) and an optional `hint`.
 */
defineOptions({ inheritAttrs: false })
const props = defineProps<{ modelValue?: T; to?: string; icon?: string; title?: string; type?: 'checkbox' | 'radio'; name?: string; value?: string; label?: string; hint?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()

function change(event: Event): void {
  const input = event.target as HTMLInputElement
  emit('update:modelValue', (props.type === 'radio' ? props.value : input.checked) as T)
}
</script>

<template>
  <RouterLink
    v-if="to"
    class="settings-item"
    :to="to"
    v-bind="$attrs"
  >
    <span class="ic"><AppIcon :name="icon ?? ''" /></span><span class="tx"><b>{{ title }}</b><small>{{ hint }}</small></span><span class="chev">›</span>
  </RouterLink>
  <label
    v-else
    :class="type === 'radio' ? 'radio-row' : 'toggle-row'"
  ><input
    v-bind="$attrs"
    :type="type ?? 'checkbox'"
    :checked="type === 'radio' ? modelValue === value : Boolean(modelValue)"
    :name="name"
    :value="value"
    @change="change"
  >
    <span><slot>{{ label }}</slot><small v-if="hint">{{ hint }}</small></span></label>
</template>
