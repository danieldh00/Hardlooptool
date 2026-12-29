<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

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

/** With two accounts you pick one of the two. Offline, or without a second account, the name is typed. */
const accounts = ref<string[]>([])
const same = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('nl') === b.trim().toLocaleLowerCase('nl')
const pick = computed(() => accounts.value.length === 2 && (!name.value || accounts.value.some((account) => same(account, name.value))))
const other = computed(() => (pick.value && name.value ? (accounts.value.find((account) => !same(account, name.value)) ?? null) : null))
const fastest = computed(() => other.value ?? runners.value?.fast ?? 'de snelste')

onMounted(async () => {
  accounts.value = (await fetchAccounts().catch(() => [])).map((account) => account.name)
})

function save(): void {
  const text = race.value.trim()
  const seconds = text ? readTypedTime(text) : null
  const valid = seconds === null || (seconds >= 12 * 60 && seconds <= 75 * 60)
  error.value = valid ? '' : 'Vul een tijd in als 32:30'
  if (!valid) return
  if (!name.value.trim()) {
    showToast('Kies eerst wie rustiger loopt')
    return
  }
  saveRunners(name.value.trim().slice(0, 40), seconds, other.value?.slice(0, 40))
  void syncNow()
  showToast('Opgeslagen voor allebei de telefoons')
}
</script>

<template>
  <form @submit.prevent="save">
    <HintText>Jullie lopen het Souplesse-schema samen: dezelfde training, ieder in het eigen tempo.</HintText>
    <fieldset
      v-if="pick"
      class="field pick-runner"
    >
      <legend>Wie loopt rustiger?</legend>
      <div class="stride-switch">
        <button
          v-for="account in accounts"
          :key="account"
          type="button"
          :aria-pressed="same(account, name)"
          @click="name = account"
        >
          {{ account }}
        </button>
      </div>
    </fieldset>
    <FormField
      v-else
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
    <HintText>Daaruit volgt het tempo dat de loper ziet en hoort. Een schatting mag ook. De tijd van {{ fastest }} vul je in bij de <RouterLink to="/coach">Coach</RouterLink>.</HintText>
    <AppButton
      variant="primary"
      type="submit"
    >
      Opslaan
    </AppButton>
  </form>
</template>
