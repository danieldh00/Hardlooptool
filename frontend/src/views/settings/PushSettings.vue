<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { onMounted, reactive, ref } from 'vue'

import { messageOf } from '@/api/errors'
import { fetchPushConfig, savePushPrefs, subscribePush, testPush, unsubscribePush, type PushConfig, type PushPrefs } from '@/api/push'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { showToast } from '@/composables/useAppState'
import { session } from '@/session'

/** Settings > "Meldingen": Web Push on this device and the notification preferences (shared by all devices). */
const config = ref<PushConfig | null>(null)
const subscribed = ref(false)
const failed = ref(false)
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const prefs = reactive<PushPrefs>({ trainingDay: false, dayTime: '08:00', weekly: false, weeklyTime: '19:00', load: false })

function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported) return null
  const registration = await navigator.serviceWorker.getRegistration()
  return registration ? registration.pushManager.getSubscription() : null
}

async function load(): Promise<void> {
  if (!session.user) return
  try {
    config.value = await fetchPushConfig()
    Object.assign(prefs, config.value.prefs)
    subscribed.value = Boolean(await currentSubscription().catch(() => null))
    failed.value = false
  } catch {
    failed.value = true
  }
}
onMounted(() => void load())

async function enable(): Promise<void> {
  if (!supported) {
    showToast('Meldingen werken hier niet. Op iPhone: zet de app eerst op je beginscherm en open hem daar.')
    return
  }
  // Ask for permission straight from the click (iOS requires a user action).
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    showToast('Geen toestemming voor meldingen')
    return
  }
  try {
    const registration = await navigator.serviceWorker.ready
    const { publicKey } = await fetchPushConfig()
    const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) }))
    await subscribePush(subscription.toJSON())
    showToast('Meldingen staan aan op dit toestel')
  } catch (error) {
    showToast(`Meldingen aanzetten lukte niet${error instanceof Error && error.message ? `: ${error.message}` : ''}`)
  }
  await load()
}

async function disable(): Promise<void> {
  const subscription = await currentSubscription()
  if (subscription) {
    try {
      await unsubscribePush(subscription.endpoint)
    } catch {
      /* server unreachable: switch off locally anyway */
    }
    await subscription.unsubscribe().catch(() => false)
    showToast('Meldingen uit op dit toestel')
  }
  await load()
}

async function test(): Promise<void> {
  try {
    const result = await testPush()
    showToast(result.sent ? 'Testmelding verstuurd' : 'Geen toestel bereikt')
  } catch {
    showToast('Versturen lukte niet')
  }
}

async function change<K extends keyof PushPrefs>(key: K, value: PushPrefs[K]): Promise<void> {
  if (typeof value === 'string' && !value) return
  prefs[key] = value
  try {
    await savePushPrefs({ [key]: value })
  } catch (error) {
    showToast(messageOf(error, 'Opslaan lukte niet (offline?)'))
  }
}
</script>

<template>
  <div class="push-info">
    <HintText v-if="!session.user">
      Log in om meldingen te krijgen.
    </HintText>
    <HintText v-else-if="failed">
      Status niet beschikbaar (offline?).
    </HintText>
    <HintText v-else-if="!config">
      Status ophalen…
    </HintText>
    <template v-else>
      <p class="small">
        {{ subscribed ? 'Meldingen staan aan op dit toestel.' : 'Meldingen staan uit op dit toestel.' }} <template v-if="config.devices">
          {{ config.devices }} toestel{{ config.devices === 1 ? '' : 'len' }} ontvangt meldingen.
        </template>
      </p>
      <ActionRow>
        <template v-if="subscribed">
          <AppButton @click="test">
            Testmelding
          </AppButton>
          <AppButton @click="disable">
            Uitzetten
          </AppButton>
        </template>
        <AppButton
          v-else
          variant="primary"
          @click="enable"
        >
          <AppIcon name="bell" /> Meldingen aanzetten
        </AppButton>
      </ActionRow>
      <HintText v-if="!supported">
        Op iPhone werken meldingen alleen als de app op je beginscherm staat (Deel → Zet op beginscherm), vanaf iOS 16.4.
      </HintText>
      <ListRow
        type="checkbox"
        :model-value="prefs.trainingDay"
        label="Herinnering op een trainingsdag"
        @update:model-value="(value) => change('trainingDay', value)"
      />
      <FormField
        :model-value="prefs.dayTime"
        label-class="inline"
        label="Om"
        type="time"
        @update:model-value="(value) => change('dayTime', String(value))"
      />
      <ListRow
        type="checkbox"
        :model-value="prefs.weekly"
        label="Zondagavond: welke dagen rennen we deze week?"
        @update:model-value="(value) => change('weekly', value)"
      />
      <FormField
        :model-value="prefs.weeklyTime"
        label-class="inline"
        label="Om"
        type="time"
        @update:model-value="(value) => change('weeklyTime', String(value))"
      />
      <ListRow
        type="checkbox"
        :model-value="prefs.load"
        label="Waarschuwing als je belasting te snel oploopt"
        hint="Gecontroleerd bij de dagelijkse herinnering, hooguit eens per week per soort"
        @update:model-value="(value) => change('load', value)"
      />
      <HintText>Deze keuzes gelden voor alle toestellen.</HintText>
    </template>
  </div>
</template>
