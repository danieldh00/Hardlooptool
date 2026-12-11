<script setup lang="ts" generic="T extends boolean | string = boolean | string">
import { RouterLink } from 'vue-router'

/**
 * The one list row. Three kinds:
 * - `to` (+ icon, title, hint): link row with chevron (settings hub)
 * - `type="checkbox"`: toggle row, `v-model` is a boolean; attributes go to the input
 * - `type="radio"`: radio row, `v-model` is the chosen value, rows of one group share `name`
 * Checkbox and radio rows take a `label` (or the default slot) and an optional `hint`.
 */
defineOptions({ inheritAttrs: false })
const model = defineModel<T>()
defineProps<{ to?: string; icon?: string; title?: string; type?: 'checkbox' | 'radio'; name?: string; value?: string; label?: string; hint?: string }>()
</script>

<template>
  <RouterLink
    v-if="to"
    class="settings-item"
    :to="to"
    v-bind="$attrs"
  >
    <span class="ic">{{ icon }}</span><span class="tx"><b>{{ title }}</b><small>{{ hint }}</small></span><span class="chev">›</span>
  </RouterLink>
  <label
    v-else
    :class="type === 'radio' ? 'radio-row' : 'toggle-row'"
  ><input
    v-bind="$attrs"
    v-model="model"
    :type="type ?? 'checkbox'"
    :name="name"
    :value="value"
  >
    <span><slot>{{ label }}</slot><small v-if="hint">{{ hint }}</small></span></label>
</template>
