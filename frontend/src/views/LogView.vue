<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import LogForm from '@/components/LogForm.vue'
import { formatDate, formatTime } from '@/domain/app-data'
import { Store, track } from '@/domain/storage'
import { formatDuration } from '@/domain/workout'

/** Loopdagboek of one run: feeling, pain, note. */
const route = useRoute()
const router = useRouter()
const id = computed(() => String(route.params.id))
const run = computed(() => {
  track()
  return Store.history.get(id.value)
})
</script>

<template>
  <template v-if="run">
    <section :key="id">
      <h2>{{ run.name }}</h2>
      <p class="muted">
        {{ formatDate(run.startedAt) }}, {{ formatTime(run.startedAt) }} · {{ formatDuration(run.elapsed) }}
      </p>
      <LogForm
        :id="id"
        title="Loopdagboek"
        @saved="router.push('/history')"
      />
      <AppButton
        to="/history"
      >
        Terug
      </AppButton>
    </section>
  </template>
  <template v-else>
    <p class="muted">
      Loopje niet gevonden.
    </p>
    <AppButton
      to="/history"
    >
      Terug
    </AppButton>
  </template>
</template>
