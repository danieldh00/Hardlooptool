<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import { showToast } from '@/composables/useAppState'
import { createSegment, loadTracks } from '@/composables/useTracks'
import { ApiError } from '@/api/errors'
import type { Streams } from '@/domain/analysis'
import type { SportKind } from '@/domain/sport'
import { decodeLine, encodeLine, lengthOf, thin } from '@/domain/tracks'
import ActivityMap from '@/views/route/ActivityMap.vue'

/** Pick the start and end of a segment on the route of a training. */
const props = defineProps<{ sport: SportKind; streams: Streams; track: [number, number][] }>()
const emit = defineEmits<{ close: [] }>()

const SHORTEST = 100
const total = computed(() => Math.floor((props.streams.d[props.streams.d.length - 1] ?? 0) / 10) * 10)
const from = ref(Math.round((total.value * 0.25) / 10) * 10)
const to = ref(Math.round((total.value * 0.5) / 10) * 10)
// The two ends push each other along, so there is always a segment left.
watch(from, (value) => { if (to.value < value + SHORTEST) to.value = Math.min(total.value, value + SHORTEST) })
watch(to, (value) => { if (from.value > value - SHORTEST) from.value = Math.max(0, value - SHORTEST) })

const indexAt = (metres: number): number => {
  const index = props.streams.d.findIndex((d) => d >= metres)
  return index < 0 ? props.streams.d.length - 1 : index
}
const part = computed(() => props.track.slice(indexAt(from.value), indexAt(to.value) + 1))
const km = (metres: number): string => (metres / 1000).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const name = ref('')
const busy = ref(false)
async function save(): Promise<void> {
  // A long segment gets wider steps: the text of a line has a limit.
  const points = encodeLine(thin(part.value, 0, part.value.length - 1, Math.max(10, (to.value - from.value) / 1500)))
  const distance = Math.round(lengthOf(decodeLine(points)))
  if (distance < SHORTEST) {
    showToast('Dit stuk is te kort of heeft geen goede GPS. Kies een ander stuk.')
    return
  }
  busy.value = true
  try {
    await createSegment({ name: name.value.trim(), sport: props.sport, distance, points })
    void loadTracks()
    showToast('Segment opgeslagen')
    emit('close')
  } catch (error) {
    showToast(error instanceof ApiError && error.status === 422 ? error.message : 'Opslaan lukte niet. Probeer het opnieuw met verbinding.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <SheetPanel
    open
    title="Segment maken"
    @close="emit('close')"
  >
    <form @submit.prevent="save">
      <ActivityMap
        :track="track"
        :part="part"
      />
      <label class="field">Begin, na {{ km(from) }} km
        <input
          v-model.number="from"
          type="range"
          min="0"
          :max="total - SHORTEST"
          step="10"
        >
      </label>
      <label class="field">Einde, na {{ km(to) }} km
        <input
          v-model.number="to"
          type="range"
          :min="SHORTEST"
          :max="total"
          step="10"
        >
      </label>
      <p>Lengte {{ km(to - from) }} km</p>
      <FormField
        v-model="name"
        label="Naam"
        name="segment-name"
        maxlength="60"
        placeholder="Klim bij het bos"
        required
      />
      <div class="actions">
        <AppButton
          variant="primary"
          type="submit"
          :disabled="busy || name.trim() === ''"
        >
          Opslaan
        </AppButton>
      </div>
    </form>
  </SheetPanel>
</template>
