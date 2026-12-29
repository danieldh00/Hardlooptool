<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import { messageOf } from '@/api/errors'
import { fetchWatchApp, sendRoute } from '@/api/watch-app'
import AppButton from '@/components/ui/AppButton.vue'
import { showToast } from '@/composables/useAppState'
import type { LatLon } from '@/domain/routeplan'
import { session } from '@/session'

/** Sends the shown route to the app on the Garmin watch. Only there when a watch is linked. */
const props = defineProps<{ name: string; points: LatLon[] }>()

const linked = ref(false)
const busy = ref(false)
const sent = ref(false)

onMounted(async () => {
  if (!session.user) return
  try {
    linked.value = (await fetchWatchApp()).pairedAt !== null
  } catch {
    /* without the server there is nothing to send to */
  }
})
watch(() => props.points, () => { sent.value = false })

async function send(): Promise<void> {
  const points = props.points
  busy.value = true
  try {
    await sendRoute(props.name, points)
    sent.value = points === props.points
    showToast('De route staat klaar voor je horloge')
  } catch (error) {
    showToast(messageOf(error, 'Versturen mislukt'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AppButton
    v-if="linked"
    class="to-watch"
    :disabled="busy || sent"
    @click="send"
  >
    {{ sent ? 'Klaar voor horloge' : 'Naar horloge' }}
  </AppButton>
</template>

<style scoped>
.to-watch {
  margin-bottom: var(--sp-3);
}
</style>
