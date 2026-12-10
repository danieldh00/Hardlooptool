<script setup lang="ts">
import { RouterLink } from 'vue-router'

/** Link back to the parent screen. */
defineProps<{ to: string }>()
</script>

<template>
  <RouterLink
    class="back-link"
    :to="to"
  >
    <slot />
  </RouterLink>
</template>
