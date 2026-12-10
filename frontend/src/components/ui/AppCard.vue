<script setup lang="ts">
/** The standard panel: optional heading (with a small muted note) and free content. `as="form"` makes it a form. */
withDefaults(defineProps<{ as?: 'div' | 'form' | 'section' | 'article'; title?: string; note?: string }>(), { as: 'div', title: undefined, note: undefined })
</script>

<template>
  <component
    :is="as"
    class="card"
  >
    <h3 v-if="title">
      {{ title }}<template v-if="note">{{ ' ' }}<span class="muted small">{{ note }}</span></template>
    </h3>
    <slot />
  </component>
</template>
