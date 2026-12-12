<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { ref } from 'vue'

import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import { showToast } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import * as Weather from '@/domain/weather'

/** Settings > "Weer": the place for the forecast with the planned trainings. */
const place = useSetting('weatherPlace')
const name = ref('')

async function search(): Promise<void> {
  const query = name.value.trim()
  if (!query) return
  try {
    const found = await Weather.geocode(query)
    if (!found) {
      showToast('Plaats niet gevonden')
      return
    }
    Weather.clearCache()
    place.value = found
    name.value = ''
    showToast(`Weer voor ${found.name}`)
  } catch {
    showToast('Zoeken lukte niet (geen verbinding?)')
  }
}

function useLocation(): void {
  if (!('geolocation' in navigator)) {
    showToast('Locatie wordt niet ondersteund')
    return
  }
  navigator.geolocation.getCurrentPosition(
    (position) => {
      Weather.clearCache()
      place.value = { name: 'mijn locatie', lat: Weather.round(position.coords.latitude), lon: Weather.round(position.coords.longitude) }
      showToast('Locatie opgeslagen')
    },
    () => {
      showToast('Geen toegang tot je locatie')
    },
    { maximumAge: 3600000, timeout: 15000 },
  )
}

function switchOff(): void {
  place.value = null
  Weather.clearCache()
}
</script>

<template>
  <HintText>
    <template v-if="place">
      Weer voor <strong>{{ place.name }}</strong> bij je geplande trainingen.
    </template>
    <template v-else>
      Nog geen plaats: kies er een om het weer bij je planning te zien.
    </template>
    Bron: Open-Meteo.
  </HintText>
  <form
    class="weather-form plan-add"
    @submit.prevent="search"
  >
    <input
      v-model="name"
      name="place"
      type="search"
      placeholder="Plaatsnaam"
      aria-label="Plaatsnaam"
    >
    <AppButton type="submit">
      Zoeken
    </AppButton>
  </form>
  <ActionRow>
    <AppButton @click="useLocation">
      <AppIcon name="pin" /> Mijn locatie
    </AppButton>
    <AppButton
      v-if="place"
      @click="switchOff"
    >
      Weer uit
    </AppButton>
  </ActionRow>
</template>
