<script setup lang="ts">
import { useRunResult } from '@/composables/useRunResult'
import type { Run } from '@/domain/types'

/** What stood out in the training of today, below the start screen. */
const props = defineProps<{ run: Run }>()
const result = useRunResult(() => props.run)
</script>

<template>
  <section
    v-if="result?.notes.length"
    class="result-notes"
  >
    <h2>Hoe het ging</h2>
    <ul>
      <li
        v-for="note in result.notes"
        :key="note"
      >
        {{ note }}
      </li>
    </ul>
  </section>
</template>
