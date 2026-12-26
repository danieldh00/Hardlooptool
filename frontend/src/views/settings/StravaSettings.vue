<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, onMounted, ref } from 'vue'

import { messageOf } from '@/api/errors'
import { disconnectStrava, fetchStravaStatus, removeStravaConfig, saveStravaConfig, setStravaWebhook, STRAVA_CONNECT_URL, syncStrava, type StravaStatus } from '@/api/strava'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import ShoeList from '@/components/ShoeList.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { formatDate, formatTime } from '@/domain/app-data'
import { session } from '@/session'

/** Settings > "Strava": API app (client id/secret), linking, shoes, manual sync and the webhook. */
const status = ref<StravaStatus | null>(null)
const failed = ref(false)
const clientId = ref('')
const clientSecret = ref('')
const hook = ref(false)
const busy = ref(false)
const domain = location.hostname

/** Whether everything old is in: before that the Strava subscription is still needed. */
const progressText = computed(() => {
  const left = status.value?.withoutDetail ?? 0
  if (status.value?.historyDone === false) return 'Je oude trainingen worden nog opgehaald.'
  if (left > 0) return `Al je trainingen zijn binnen. Bij ${String(left)} daarvan ontbreken nog de details (hartslag, route, rondes).`
  return 'Al je trainingen zijn binnen, met details.'
})

async function load(): Promise<void> {
  if (!session.user) return
  try {
    status.value = await fetchStravaStatus()
    clientId.value = status.value.clientId ?? ''
    hook.value = Boolean(status.value.webhook)
    failed.value = false
  } catch {
    failed.value = true
  }
}
onMounted(() => void load())

async function save(): Promise<void> {
  busy.value = true
  try {
    await saveStravaConfig(clientId.value, clientSecret.value)
    clientSecret.value = ''
    showToast('Strava-instellingen opgeslagen')
    await load()
  } catch (error) {
    showToast(messageOf(error, 'Opslaan mislukt'))
  } finally {
    busy.value = false
  }
}

async function removeConfig(): Promise<void> {
  if (!(await ask({ title: 'Strava-gegevens verwijderen?', text: 'Het client-id en het secret gaan weg.', yes: 'Verwijderen', danger: true }))) return
  try {
    await removeStravaConfig()
    showToast('Strava-instellingen verwijderd')
    await load()
  } catch (error) {
    showToast(messageOf(error, 'Verwijderen mislukt'))
  }
}

async function disconnect(): Promise<void> {
  if (!(await ask({ title: 'Strava ontkoppelen?', text: 'Opgehaalde trainingen blijven staan.', yes: 'Ontkoppelen', danger: true }))) return
  try {
    await disconnectStrava()
    showToast('Strava ontkoppeld')
  } catch {
    showToast('Ontkoppelen lukte niet')
  }
  await load()
}

async function syncNowFromStrava(): Promise<void> {
  try {
    await syncStrava()
    await syncNow()
  } catch (error) {
    showToast(messageOf(error, 'Ophalen lukte niet'))
  }
  await load()
}

async function toggleHook(on: boolean): Promise<void> {
  hook.value = on
  try {
    await setStravaWebhook(on)
    showToast(on ? 'Automatisch bijwerken staat aan' : 'Automatisch bijwerken staat uit')
  } catch (error) {
    hook.value = !on
    showToast(messageOf(error, 'Lukte niet'))
  }
}
</script>

<template>
  <div class="strava-info">
    <HintText v-if="!session.user">
      Log in om Strava te koppelen.
    </HintText>
    <HintText v-else-if="failed">
      Status niet beschikbaar (offline?).
    </HintText>
    <HintText v-else-if="!status">
      Status ophalen…
    </HintText>
    <template v-else>
      <HintText v-if="!status.configured">
        Nog niet ingesteld. Maak een gratis API-app op <a
          href="https://www.strava.com/settings/api"
          target="_blank"
          rel="noopener"
        >strava.com/settings/api</a> met als <em>Authorization Callback Domain</em> <code>{{ domain }}</code>, en vul hieronder Client ID en Client Secret in. Het secret wordt versleuteld op de server bewaard.
      </HintText>
      <template v-else>
        <template v-if="status.connected">
          <p class="small">
            Gekoppeld<template v-if="status.athlete">
              {{ ' ' }}als <strong>{{ status.athlete }}</strong>
            </template>. <template v-if="status.lastSync">
              Laatst opgehaald: {{ formatDate(status.lastSync) }} {{ formatTime(status.lastSync) }}.
            </template>
          </p>
          <HintText>{{ progressText }}</HintText>
          <ShoeList :shoes="status.shoes" />
          <ActionRow>
            <AppButton @click="syncNowFromStrava">
              <AppIcon name="refresh" /> Nu ophalen
            </AppButton>
            <AppButton @click="disconnect">
              Ontkoppelen
            </AppButton>
          </ActionRow>
          <ListRow
        type="checkbox"
            :model-value="hook"
            label="Automatisch bijwerken"
            hint="Strava meldt een nieuw loopje meteen aan de app (webhook), ook als de app dicht is. Aanzetten kan alleen via het publieke https-adres."
            @update:model-value="toggleHook"
          />
        </template>
        <template v-else>
          <HintText>Haal je loopjes (afstand, tempo, hartslag) en schoenen op uit Strava. Alleen lezen.</HintText>
          <AppButton
            class="strava-btn"
            :href="STRAVA_CONNECT_URL"
          >
            Koppelen met Strava
          </AppButton>
        </template>
        <HintText v-if="status.source === 'env'">
          API-app ingesteld via de serverconfiguratie (STRAVA_CLIENT_ID/SECRET).
        </HintText>
        <details
          v-else
          class="strava-app"
        >
          <summary class="small">
            API-app: client-id {{ status.clientId }}
          </summary>
          <HintText v-if="status.connected">
            Ontkoppel eerst om een andere API-app in te stellen. Een nieuw secret van dezelfde app kun je wel opslaan.
          </HintText>
        </details>
      </template>
      <form
        v-if="!status.configured || (status.source !== 'env' && status.configured)"
        class="strava-form"
        @submit.prevent="save"
      >
        <FormField
          v-model="clientId"
          label="Client ID"
          name="clientId"
          inputmode="numeric"
          autocomplete="off"
          required
          placeholder="bijv. 123456"
        />
        <FormField
          v-model="clientSecret"
          label="Client Secret"
          name="clientSecret"
          type="password"
          autocomplete="off"
          :required="!status.configured"
          :placeholder="status.configured ? 'Leeg laten = huidige houden' : ''"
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
            @click="removeConfig"
          >
            Verwijderen
          </AppButton>
        </ActionRow>
      </form>
    </template>
  </div>
</template>
