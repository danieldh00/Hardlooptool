<script setup lang="ts">
/** Screen heading with room for actions on the right. */
defineProps<{ title: string }>()
</script>

<template>
  <div class="section-head">
    <h2>{{ title }}</h2>
    <slot />
  </div>
</template>
