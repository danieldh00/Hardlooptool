<script setup lang="ts">
import { RouterLink } from 'vue-router'

import AppIcon from './AppIcon.vue'

/** Link back to the parent screen. */
defineProps<{ to: string }>()
</script>

<template>
  <RouterLink
    class="back-link"
    :to="to"
  >
    <AppIcon
      name="chevron"
      class="back"
    /><slot />
  </RouterLink>
</template>
