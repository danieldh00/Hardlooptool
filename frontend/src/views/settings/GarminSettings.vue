<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import { computed, onMounted, ref } from 'vue'

import { fetchGarminStatus, removeGarminKey, saveGarminKey, type GarminStatus } from '@/api/garmin'
import { messageOf } from '@/api/errors'
import ConnectionState from '@/components/ConnectionState.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import { showToast } from '@/composables/useAppState'
import { session } from '@/session'
import WatchAppLink from '@/views/settings/WatchAppLink.vue'

/** Settings > "Garmin": the personal API key (read only), stored encrypted on the server. */
const status = ref<GarminStatus | null>(null)
const failed = ref(false)
const key = ref('')
const expiresOn = ref('')
const busy = ref(false)

const expiryText = computed(() => {
  const days = status.value?.daysLeft
  if (days === null || days === undefined) return 'Vervaldatum onbekend.'
  if (days < 0) return 'De sleutel is verlopen. Maak een nieuwe aan.'
  if (days <= 14) return `De sleutel verloopt ${days === 0 ? 'vandaag' : days === 1 ? 'morgen' : `over ${String(days)} dagen`}. Maak snel een nieuwe aan.`
  return `De sleutel is nog ${String(days)} dagen geldig.`
})

async function load(): Promise<void> {
  if (!session.user) return
  try {
    status.value = await fetchGarminStatus()
    failed.value = false
  } catch {
    failed.value = true
  }
}
onMounted(() => void load())

async function save(): Promise<void> {
  busy.value = true
  try {
    status.value = await saveGarminKey(key.value.trim(), expiresOn.value === '' ? null : expiresOn.value)
    key.value = ''
    expiresOn.value = ''
    showToast('Garmin-sleutel opgeslagen')
  } catch (error) {
    showToast(messageOf(error, 'Opslaan mislukt'))
  } finally {
    busy.value = false
  }
}

async function remove(): Promise<void> {
  if (!(await ask({ title: 'Garmin-sleutel verwijderen?', yes: 'Verwijderen', danger: true }))) return
  try {
    status.value = await removeGarminKey()
    showToast('Garmin-sleutel verwijderd')
  } catch (error) {
    showToast(messageOf(error, 'Verwijderen mislukt'))
  }
}
</script>

<template>
  <div class="garmin-info">
    <HintText v-if="!session.user">
      Log in om Garmin te koppelen.
    </HintText>
    <HintText v-else-if="failed">
      Status niet beschikbaar (offline?).
    </HintText>
    <HintText v-else-if="!status">
      Status ophalen…
    </HintText>
    <template v-else>
      <HintText v-if="status.configured">
        Sleutel opgeslagen. {{ expiryText }}
      </HintText>
      <ConnectionState
        v-if="status.configured"
        :last-sync="status.lastSync"
        :last-error="status.lastError"
      />
      <HintText v-if="!status.configured">
        Maak in Garmin Connect (website) een persoonlijke API-sleutel aan en plak die hieronder. Garmin toont hem één keer. De sleutel is alleen lezen en wordt versleuteld op de server bewaard.
      </HintText>
      <form
        class="garmin-form"
        @submit.prevent="save"
      >
        <FormField
          v-model="key"
          label="API-sleutel"
          name="garminKey"
          type="password"
          autocomplete="off"
          required
        />
        <FormField
          v-model="expiresOn"
          label="Vervaldatum (optioneel, voor de herinnering)"
          name="garminExpiresOn"
          type="date"
        />
        <ActionRow>
          <AppButton
            variant="primary"
            type="submit"
            :disabled="busy"
          >
            Opslaan
          </AppButton>
          <AppButton
            v-if="status.configured"
            @click="remove"
          >
            Verwijderen
          </AppButton>
        </ActionRow>
      </form>
      <WatchAppLink />
    </template>
  </div>
</template>
