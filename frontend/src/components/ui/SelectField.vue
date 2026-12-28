<script setup lang="ts">
/** Labelled select. Options are `{ value, label }`; `groups` renders optgroups instead; the default slot adds extra options. */
defineOptions({ inheritAttrs: false })
export interface SelectOption {
  value: string | number
  label: string
}
export interface SelectGroup {
  label: string
  items: SelectOption[]
}
const model = defineModel<string | number | null>({ required: true })
defineProps<{ label: string; labelClass?: string; options?: SelectOption[]; groups?: SelectGroup[]; error?: string }>()
</script>

<template>
  <label :class="['field', labelClass]">{{ label }}
    <select
      v-bind="$attrs"
      v-model="model"
    >
      <slot name="before" />
      <option
        v-for="option in options ?? []"
        :key="option.value"
        :value="option.value"
      >{{ option.label }}</option>
      <optgroup
        v-for="group in groups ?? []"
        :key="group.label"
        :label="group.label"
      >
        <option
          v-for="option in group.items"
          :key="option.value"
          :value="option.value"
        >{{ option.label }}</option>
      </optgroup>
      <slot />
    </select>
    <span
      v-if="error"
      class="warning small"
    >{{ error }}</span>
  </label>
</template>
