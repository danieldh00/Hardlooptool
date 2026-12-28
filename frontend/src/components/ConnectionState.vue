<script setup lang="ts">
import { formatDate, formatTime } from '@/domain/app-data'

/** When a connection last fetched something, and what has gone wrong since. */
defineProps<{ lastSync?: number | null | undefined; lastError?: { at: number; message: string } | null | undefined }>()
</script>

<template>
  <p
    v-if="lastSync"
    class="small"
  >
    Laatst opgehaald: {{ formatDate(lastSync) }} {{ formatTime(lastSync) }}.
  </p>
  <p
    v-if="lastError"
    class="error small"
  >
    Laatste poging mislukt ({{ formatDate(lastError.at) }} {{ formatTime(lastError.at) }}): {{ lastError.message }}
  </p>
</template>
