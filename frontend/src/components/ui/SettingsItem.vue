<script setup lang="ts">
import { RouterLink } from 'vue-router'

/** One row of a list of links with an icon, a title, a hint and a chevron (the settings hub). */
defineProps<{ to: string; icon: string; title: string; hint: string }>()
</script>

<template>
  <RouterLink
    class="settings-item"
    :to="to"
  >
    <span class="ic">{{ icon }}</span><span class="tx"><b>{{ title }}</b><small>{{ hint }}</small></span><span class="chev">›</span>
  </RouterLink>
</template>
