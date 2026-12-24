<script setup lang="ts">
import BackLink from './BackLink.vue'

/** Big name of a screen, with the way back above it and room for actions on the right. */
withDefaults(defineProps<{ title: string; back?: string; backTo?: string }>(), { back: undefined, backTo: '/settings' })
</script>

<template>
  <BackLink
    v-if="back"
    :to="backTo"
  >
    {{ back }}
  </BackLink>
  <div class="section-head">
    <h1 class="page-title">
      {{ title }}
    </h1>
    <slot />
  </div>
</template>
