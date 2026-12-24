<script setup lang="ts">
import { computed, ref } from 'vue'

import SelectField from '@/components/ui/SelectField.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppButton from '@/components/ui/AppButton.vue'
import RunDataFields from '@/components/RunDataFields.vue'
import SetEditor from '@/components/SetEditor.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { parseHr, parseKm } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { sportOf } from '@/domain/sport'
import { Store } from '@/domain/storage'

/** Training diary: feeling (RPE), pain and a note, plus distance and heart rate. Saves to the history record. */
const painOptions = [{ value: '', label: 'Nee, nergens last van' }, ...Stats.PAIN_AREAS.map((area) => ({ value: area.value, label: area.label }))]

const props = defineProps<{ id: string; title: string }>()
const emit = defineEmits<{ saved: [] }>()

const record = computed(() => Store.history.get(props.id))
const rpe = ref(record.value?.rpe ?? 0)
const painArea = ref(record.value?.painArea ?? '')
const painLevel = ref(record.value?.painLevel ?? 3)
const note = ref(record.value?.note ?? '')
const distance = ref(record.value?.distance ? String(Math.round(record.value.distance / 10) / 100).replace('.', ',') : '')
const sets = ref(record.value?.sets ?? [])
const avgHr = ref(record.value?.avgHr ? String(record.value.avgHr) : '')

function save(): void {
  const current = record.value
  if (!current) {
    showToast('Training niet gevonden')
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
    ...(sportOf(current) === 'strength' ? { sets: sets.value.length > 0 ? sets.value : null } : {}),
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
    <SelectField
      v-model="painArea"
      label="Pijn of klachten?"
      name="painArea"
      :options="painOptions"
    />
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
    <SetEditor
      v-if="record && sportOf(record) === 'strength'"
      v-model="sets"
    />
    <RunDataFields
      v-model:distance="distance"
      v-model:avg-hr="avgHr"
      :sport="record ? sportOf(record) : 'run'"
    />
    <AppButton
      variant="primary"
      type="submit"
    >
      Opslaan
    </AppButton>
  </AppCard>
</template>
