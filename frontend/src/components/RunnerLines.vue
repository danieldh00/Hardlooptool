<script setup lang="ts">
import { computed } from 'vue'

import { runnerLines } from '@/composables/useRunners'
import type { Training } from '@/domain/workout'

/** Who does what in a training that two run together: one line per runner. */
const props = defineProps<{ training: Pick<Training, 'items'>; short?: boolean }>()
const lines = computed(() => runnerLines(props.training))
</script>

<template>
  <dl class="runner-lines">
    <div
      v-for="item in lines"
      :key="item.role"
    >
      <dt>{{ item.name }}</dt>
      <dd>{{ item.does }}<small v-if="!short && item.then">{{ item.then }}</small></dd>
    </div>
  </dl>
</template>

<style scoped>
.runner-lines { display: grid; gap: 8px; margin: 14px 0; }
.runner-lines > div { display: grid; grid-template-columns: minmax(74px, auto) 1fr; gap: 12px; line-height: 1.3; }
dt { font-weight: 640; overflow-wrap: anywhere; }
dd { margin: 0; font-variant-numeric: tabular-nums; }
small { display: block; font-size: .95rem; color: var(--muted); }
</style>
