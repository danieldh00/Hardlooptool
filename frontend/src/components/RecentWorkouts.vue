<script setup lang="ts">
import { computed } from 'vue'

import ListRow from '@/components/ui/ListRow.vue'
import WorkoutRow from '@/components/WorkoutRow.vue'
import { allWorkouts } from '@/domain/app-data'
import { track } from '@/domain/storage'

/** The last three trainings, of any sport, with the way to all of them. */
const recent = computed(() => {
  track()
  return allWorkouts().sort((a, b) => b.startedAt - a.startedAt).slice(0, 3)
})
</script>

<template>
  <section
    v-if="recent.length > 0"
    class="recent"
  >
    <h2>Laatste trainingen</h2>
    <ul class="history">
      <WorkoutRow
        v-for="run in recent"
        :key="run.id"
        :run="run"
        brief
      />
    </ul>
    <ListRow
      to="/history"
      title="Alle trainingen"
    />
  </section>
</template>
