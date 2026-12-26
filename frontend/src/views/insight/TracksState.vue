<script setup lang="ts">
import { loadingTracks, tracksOnline } from '@/composables/useTracks'

/** What to say while there are no GPS lines to show. */
</script>

<template>
  <p
    class="muted"
    aria-live="polite"
  >
    {{ loadingTracks ? 'Je routes worden opgehaald. De eerste keer duurt dat even.' : tracksOnline ? 'Nog geen trainingen met GPS.' : 'Ophalen lukte niet. Kijk of je verbinding hebt en open dit scherm opnieuw.' }}
  </p>
</template>
