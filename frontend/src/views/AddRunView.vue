<script setup lang="ts">
import PageHeader from '@/components/ui/PageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import TimeField from '@/components/ui/TimeField.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import RpeBars from '@/components/RpeBars.vue'
import RunDataFields from '@/components/RunDataFields.vue'
import SetEditor from '@/components/SetEditor.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { currentDay } from '@/composables/useDay'
import { parseHr, parseKm } from '@/domain/app-data'
import { hasDistance, isSport, SPORT_NAMES, type SportKind } from '@/domain/sport'
import { Store } from '@/domain/storage'
import { readTypedTime } from '@/domain/typed-time'
import type { StrengthSet } from '@/domain/types'
import SportPicker from '@/studio/SportPicker.vue'

/** "Training toevoegen": any sport, done without the app. */
const router = useRouter()
const asked = useRoute().query.sport
const sport = ref<SportKind>(isSport(asked) ? asked : 'run')
/** The server refuses longer trainings. */
const MAX_ELAPSED = 24 * 3600
const now = new Date()
const today = currentDay
const name = ref('')
const usualName = computed(() => (sport.value === 'run' ? 'Loopje' : SPORT_NAMES[sport.value]))
const day = ref(today.value)
const time = ref(`${String(now.getHours()).padStart(2, '0')}:00`)
const elapsedText = ref('')
const timeError = ref('')
const distance = ref('')
const avgHr = ref('')
const rpe = ref(0)
const sets = ref<StrengthSet[]>([])

function submit(): void {
  const elapsed = readTypedTime(elapsedText.value)
  timeError.value = !(elapsed > 0) ? 'Vul de tijd in als 27:30 of 1:05:00' : elapsed > MAX_ELAPSED ? 'Een training duurt maximaal 24 uur' : ''
  if (timeError.value) {
    showToast(timeError.value)
    return
  }
  const meters = hasDistance(sport.value) ? parseKm(distance.value) : null
  const bpm = parseHr(avgHr.value)
  if (meters === undefined) {
    showToast('Afstand tussen 0,1 en 200 km')
    return
  }
  if (bpm === undefined) {
    showToast('Hartslag tussen 60 en 230')
    return
  }
  const [year, month, date] = day.value.split('-').map(Number)
  const [hours, minutes] = (time.value || '12:00').split(':').map(Number)
  const startedAt = new Date(year ?? 0, (month ?? 1) - 1, date, hours, minutes).getTime()
  if (!Number.isFinite(startedAt) || startedAt > Date.now() + 60000) {
    showToast('Kies een datum in het verleden')
    return
  }
  Store.history.put({
    trainingId: null,
    name: name.value.trim().slice(0, 80) || usualName.value,
    sport: sport.value,
    startedAt,
    elapsed,
    planned: elapsed,
    completed: true,
    rpe: rpe.value || null,
    note: null,
    painArea: null,
    painLevel: null,
    distance: meters,
    avgHr: bpm,
    ...(sport.value === 'strength' && sets.value.length > 0 ? { sets: sets.value } : {}),
  })
  void syncNow()
  showToast('Toegevoegd')
  void router.push('/history')
}
</script>

<template>
  <section>
    <PageHeader
      title="Training toevoegen"
      back="Trainingen"
      back-to="/history"
    />
    <HintText>
      Voor een training zonder de app. Telt mee op je dashboard en voor je jaardoel.
    </HintText>
    <SportPicker
      v-model="sport"
      class="sport-pick-page"
    />
    <AppCard
      as="form"
      class="log-form"
      data-add
      @submit.prevent="submit"
    >
      <FormField
        v-model="name"
        label="Naam"
        name="name"
        type="text"
        maxlength="80"
        :placeholder="usualName"
      />
      <div class="field-row">
        <FormField
          v-model="day"
          label="Datum"
          name="day"
          type="date"
          :max="today"
          required
        />
        <FormField
          v-model="time"
          label="Starttijd"
          name="time"
          type="time"
          required
        />
      </div>
      <TimeField
        v-model="elapsedText"
        label="Tijd"
        name="elapsed"
        :error="timeError"
      />
      <SetEditor
        v-if="sport === 'strength'"
        v-model="sets"
      />
      <RunDataFields
        v-model:distance="distance"
        v-model:avg-hr="avgHr"
        :sport="sport"
      />
      <fieldset class="rpe">
        <legend>Hoe zwaar voelde het? <HintText as="span">optioneel</HintText></legend>
        <RpeBars v-model="rpe" />
      </fieldset>
      <AppButton
        variant="primary"
        type="submit"
      >
        Toevoegen
      </AppButton>
    </AppCard>
  </section>
</template>
