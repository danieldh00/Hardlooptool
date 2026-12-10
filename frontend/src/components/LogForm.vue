<script setup lang="ts">
import { computed, ref } from 'vue'

import AppCard from '@/components/ui/AppCard.vue'
import AppButton from '@/components/ui/AppButton.vue'
import RunDataFields from '@/components/RunDataFields.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { parseHr, parseKm } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { Store } from '@/domain/storage'

/** Running diary: feeling (RPE), pain and a note, plus distance and heart rate. Saves to the history record. */
const props = defineProps<{ id: string; title: string }>()
const emit = defineEmits<{ saved: [] }>()

const record = computed(() => Store.history.get(props.id))
const rpe = ref(record.value?.rpe ?? 0)
const painArea = ref(record.value?.painArea ?? '')
const painLevel = ref(record.value?.painLevel ?? 3)
const note = ref(record.value?.note ?? '')
const distance = ref(record.value?.distance ? String(Math.round(record.value.distance / 10) / 100).replace('.', ',') : '')
const avgHr = ref(record.value?.avgHr ? String(record.value.avgHr) : '')

function save(): void {
  const current = record.value
  if (!current) {
    showToast('Loopje niet gevonden')
    return
  }
  const meters = parseKm(distance.value)
  const bpm = parseHr(avgHr.value)
  if (meters === undefined) {
    showToast('Afstand tussen 0,1 en 200 km')
    return
  }
  if (bpm === undefined) {
    showToast('Hartslag tussen 60 en 230')
    return
  }
  const { dirty: _dirty, ...clean } = current as typeof current & { dirty?: boolean }
  Store.history.put({
    ...clean,
    rpe: rpe.value || null,
    painArea: painArea.value || null,
    painLevel: painArea.value ? painLevel.value : null,
    note: note.value.trim().slice(0, Stats.NOTE_LENGTH) || null,
    distance: meters,
    avgHr: bpm,
  })
  void syncNow()
  showToast('Opgeslagen')
  emit('saved')
}
</script>

<template>
  <AppCard
as="form" class="log-form"
   
    :data-log="id"
    @submit.prevent="save"
  >
    <h3>{{ title }}</h3>
    <fieldset class="rpe">
      <legend>Hoe zwaar voelde het? <span class="rpe-label muted small">{{ rpe ? Stats.RPE_LABELS[rpe] : 'Kies 1 (heel licht) tot 10 (maximaal)' }}</span></legend>
      <div class="rpe-grid">
        <label
          v-for="n in 10"
          :key="n"
          :class="`rpe-${String(n)}`"
        ><input
          v-model.number="rpe"
          type="radio"
          name="rpe"
          :value="n"
        ><span>{{ n }}</span></label>
      </div>
    </fieldset>
    <label class="field">Pijn of klachten?
      <select
        v-model="painArea"
        name="painArea"
      >
        <option value="">Nee, nergens last van</option>
        <option
          v-for="area in Stats.PAIN_AREAS"
          :key="area.value"
          :value="area.value"
        >{{ area.label }}</option>
      </select>
    </label>
    <label
      class="field pain-level"
      :hidden="!painArea"
    ><span>Hoeveel last? <output>{{ painLevel }}</output>/10</span>
      <input
        v-model.number="painLevel"
        type="range"
        name="painLevel"
        min="1"
        max="10"
        step="1"
      >
    </label>
    <label class="field">Notitie
      <textarea
        v-model="note"
        name="note"
        rows="2"
        :maxlength="Stats.NOTE_LENGTH"
        placeholder="Bijv. warm, zware benen, lekker ritme"
      />
    </label>
    <RunDataFields
      v-model:distance="distance"
      v-model:avg-hr="avgHr"
    />
    <AppButton
      variant="primary"
      type="submit"
    >
      Opslaan
    </AppButton>
  </AppCard>
</template>
