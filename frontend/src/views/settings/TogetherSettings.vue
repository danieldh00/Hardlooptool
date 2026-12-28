<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import { fetchAccounts } from '@/api/accounts'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import TimeField from '@/components/ui/TimeField.vue'
import HintText from '@/components/ui/HintText.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { runners, saveRunners } from '@/composables/useRunners'
import { Store } from '@/domain/storage'
import { readTypedTime } from '@/domain/typed-time'
import { formatDuration } from '@/domain/workout'
import { session } from '@/session'

/** Settings > "Samen lopen": who runs along and at which level, filled in once for both phones. */
const storedRace = (): string => {
  const time = runners.value?.steadyTime ?? Store.settings().duoRaceTime
  return time ? formatDuration(time) : ''
}
const name = ref(runners.value?.steady ?? '')
const race = ref(storedRace())
// Filled in on the other phone while this screen is open: take that over, except in a field that was changed here.
watch([() => runners.value?.steady ?? '', storedRace], ([steady, time], [oldSteady, oldTime]) => {
  if (name.value === oldSteady) name.value = steady
  if (race.value === oldTime) race.value = time
})
const error = ref('')

onMounted(async () => {
  if (name.value) return
  // With one other account it is clear who runs along. Offline the name is simply typed.
  const others = (await fetchAccounts().catch(() => [])).filter((account) => account.id !== session.user?.id)
  if (others.length === 1 && others[0] && !name.value) name.value = others[0].name
})

function save(): void {
  const text = race.value.trim()
  const seconds = text ? readTypedTime(text) : null
  const valid = seconds === null || (seconds >= 12 * 60 && seconds <= 75 * 60)
  error.value = valid ? '' : 'Vul een tijd in als 32:30'
  if (!valid || !name.value.trim()) return
  saveRunners(name.value.trim().slice(0, 40), seconds)
  void syncNow()
  showToast('Opgeslagen voor allebei de telefoons')
}
</script>

<template>
  <form @submit.prevent="save">
    <HintText>Jullie lopen het Souplesse-schema samen: dezelfde training, ieder in het eigen tempo. Jouw tempo komt uit de Coach.</HintText>
    <FormField
      v-model="name"
      label="Wie loopt rustiger?"
      name="steadyName"
      type="text"
      maxlength="40"
      required
    />
    <TimeField
      v-model="race"
      label="Tijd van die loper op 5 km (mag leeg)"
      name="steadyTime"
      placeholder="32:30"
      :error="error"
    />
    <HintText>Daaruit volgt het tempo dat de loper ziet en hoort. Een schatting mag ook.</HintText>
    <AppButton
      variant="primary"
      type="submit"
    >
      Opslaan
    </AppButton>
  </form>
</template>
