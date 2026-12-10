<script setup lang="ts">
/** Small muted explanatory text; `as="span"` for use inside a line. */
withDefaults(defineProps<{ as?: 'p' | 'span' }>(), { as: 'p' })
</script>

<template>
  <component
    :is="as"
    class="muted small"
  >
    <slot />
  </component>
</template>
