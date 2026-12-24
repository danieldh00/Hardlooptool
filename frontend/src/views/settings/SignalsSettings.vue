<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import ListRow from '@/components/ui/ListRow.vue'
import SelectField from '@/components/ui/SelectField.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { useSetting } from '@/composables/useSetting'
import * as Cues from '@/domain/audio'
import { Store } from '@/domain/storage'

/** Settings > "Signalen en geluid": beeps, speech, vibration, voice, volume, lead-in and screen-off mode. */
const beeps = useSetting('beeps')
const countdown = useSetting('countdown')
const halfway = useSetting('halfway')
const speech = useSetting('speech')
const vibrate = useSetting('vibrate')
const voiceURI = useSetting('voiceURI')
const volume = useSetting('volume')
const liveScene = useSetting('liveScene')
const leadIn = useSetting('leadIn')
const audioMode = useSetting('audioMode')

const voiceOptions = computed(() => Cues.voices().map((voice) => ({ value: voice.voiceURI, label: `${voice.name} (${voice.lang})` })))
const leadInOptions = [0, 3, 5, 10, 15].map((n) => ({ value: n, label: n ? `${String(n)} seconden` : 'Direct beginnen' }))
</script>

<template>
  <SubHeading>Tijdens de training</SubHeading>
  <ListRow
    v-model="liveScene"
    type="checkbox"
    label="Bewegend beeld"
    hint="Uit scheelt batterij bij lange trainingen"
  />
  <ListRow
        v-model="beeps"
    type="checkbox"
    label="Piepjes bij elke nieuwe stap"
  />
  <ListRow
        v-model="countdown"
    type="checkbox"
    label="Aftellen (3-2-1) voor elke wissel"
  />
  <ListRow
        v-model="halfway"
    type="checkbox"
    label="Dubbel piepje halverwege een stap"
    hint="Alleen bij stappen van een minuut of langer"
  />
  <ListRow
        v-model="speech"
    type="checkbox"
    label="Gesproken aankondiging"
    hint="Bijv. &quot;Wandelen, 1 minuut en 30 seconden, ronde 3 van 8&quot;"
  />
  <ListRow
        v-model="vibrate"
    type="checkbox"
    label="Trillen"
    hint="Werkt op Android; iPhone ondersteunt dit niet in de browser"
  />
  <SelectField
    v-model="voiceURI"
    label="Stem"
    :options="voiceOptions"
  >
    <template #before>
      <option value="">
        Standaard Nederlandse stem
      </option>
    </template>
  </SelectField>
  <FormField
    v-model.number="volume"
    label="Volume signalen"
    type="range"
    min="0.1"
    max="1"
    step="0.1"
  />
  <SelectField
    v-model.number="leadIn"
    label="Aftellen voor de start"
    :options="leadInOptions"
  />
  <SubHeading>Scherm uit / muziek</SubHeading>
  <ListRow
        v-model="audioMode"
    type="radio"
    name="audioMode"
    value="background"
    label="Blijft werken met scherm uit"
    hint="Aanbevolen. Op iPhone pauzeert dit wel muziek uit een andere app."
  />
  <ListRow
        v-model="audioMode"
    type="radio"
    name="audioMode"
    value="mix"
    label="Over mijn muziek heen"
    hint="Scherm moet aan blijven; de app houdt het scherm wakker waar de browser dat toestaat."
  />
  <AppButton @click="Cues.test(Store.settings())">
    <AppIcon name="volume" /> Geluid testen
  </AppButton>
</template>
