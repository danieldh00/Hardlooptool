<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
/** Amber warning block; the spacing above and below lives in `.warning`. */
</script>

<template>
  <p class="warning small">
    <AppIcon name="alert" /> <slot />
  </p>
</template>
