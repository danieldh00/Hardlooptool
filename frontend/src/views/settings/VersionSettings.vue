<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { fetchAccessStatus, unlockAccess } from '@/api/access'
import { messageOf } from '@/api/errors'
import { checkForRelease, fetchVersion, startUpdate, type VersionInfo } from '@/api/system'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { showToast } from '@/composables/useAppState'
import { formatDate, formatTime } from '@/domain/app-data'
import { session } from '@/session'

import PasswordDialog from './PasswordDialog.vue'
import { askPassword } from './passwordPrompt'

/**
 * Settings > "Versie en updates": the running version, the newest release and "Nu bijwerken". The update itself runs
 * on the server (a server task picks up the request); this screen only asks and follows the outcome.
 */
const info = ref<VersionInfo | null>(null)
const failed = ref(false)
const busy = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

const running = computed(() => info.value?.update?.status === 'pending' || info.value?.update?.status === 'running')
const stalled = computed(() => Boolean(info.value?.update?.stalled))
const stamp = (ms: number): string => `${formatDate(ms)} ${formatTime(ms)}`

async function load(): Promise<void> {
  if (!session.user) return
  try {
    info.value = await fetchVersion()
    failed.value = false
  } catch {
    // During an update the app restarts for a moment: keep the last answer and try again.
    failed.value = info.value === null
  }
  poll()
}

/** Follows a running update every 5 seconds, otherwise stops. */
function poll(): void {
  if (running.value && timer === undefined) timer = setInterval(() => void load(), 5000)
  if (!running.value && timer !== undefined) {
    clearInterval(timer)
    timer = undefined
  }
}

onMounted(() => void load())
onBeforeUnmount(() => {
  if (timer !== undefined) clearInterval(timer)
})

async function lookForRelease(): Promise<void> {
  busy.value = true
  try {
    await checkForRelease()
    showToast('Controleren…')
    await new Promise((resolve) => setTimeout(resolve, 4000))
    await load()
  } catch (error) {
    showToast(messageOf(error, 'Controleren lukte niet'))
  } finally {
    busy.value = false
  }
}

async function update(): Promise<void> {
  const status = await fetchAccessStatus().catch(() => null)
  if (status === null) {
    showToast('Status niet beschikbaar (offline?)')
    return
  }
  if (!status.passwordSet) {
    showToast('Stel eerst een beheerderswachtwoord in (Wachtwoord en API-toegang)')
    return
  }
  if (!(await ask({ title: 'App bijwerken?', text: 'De app herstart kort.', yes: 'Bijwerken' }))) return
  const password = await askPassword('Bijwerken')
  if (password === null) return
  busy.value = true
  try {
    if (!status.unlocked) await unlockAccess(password)
    await startUpdate(password)
    showToast('Update aangevraagd')
    await load()
  } catch (error) {
    showToast(messageOf(error, 'Bijwerken lukte niet'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HintText v-if="!session.user">
    Log in om de versie te zien.
  </HintText>
  <HintText v-else-if="failed">
    Versie niet beschikbaar (offline?).
  </HintText>
  <HintText v-else-if="!info">
    Versie ophalen…
  </HintText>
  <template v-else>
    <SubHeading>Draait nu</SubHeading>
    <p class="small">
      Versie <strong>{{ info.commit ? `testbuild ${info.commit}` : info.version }}</strong><template v-if="info.channel">
        {{ ' ' }}· volgt {{ info.channel === 'stable' ? 'releases' : 'master' }}
      </template>
    </p>

    <SubHeading>Nieuwste release</SubHeading>
    <p
      v-if="info.latest"
      class="small"
    >
      <a
        :href="info.latest.url"
        target="_blank"
        rel="noopener"
      >{{ info.latest.version }}</a>
      <template v-if="info.latest.publishedAt">
        {{ ' ' }}· uitgebracht {{ formatDate(Date.parse(info.latest.publishedAt)) }}
      </template>
      <template v-if="info.updateAvailable">
        {{ ' ' }}· <strong>nieuwe versie beschikbaar</strong>
      </template>
      <template v-else-if="info.updateAvailable === false">
        {{ ' ' }}· je loopt bij
      </template>
    </p>
    <HintText v-else>
      Nog niet gecontroleerd.
    </HintText>

    <template v-if="info.update">
      <SubHeading>Laatste update</SubHeading>
      <HintText v-if="info.update.status === 'pending' && stalled">
        Aangevraagd op {{ stamp(info.update.requestedAt) }}, maar de server heeft het nog niet opgepakt. De server-timer voor aanvragen staat waarschijnlijk niet aan (servertaak 0011).
      </HintText>
      <HintText v-else-if="info.update.status === 'pending'">
        Aangevraagd op {{ stamp(info.update.requestedAt) }}; de server pakt het binnen een minuut op.
      </HintText>
      <HintText v-else-if="info.update.status === 'running'">
        Bezig met bijwerken… Het scherm kan even uitvallen terwijl de app herstart.
      </HintText>
      <HintText v-else-if="info.update.status === 'done' && info.updateAvailable && info.update.message?.startsWith('geen nieuwe images')">
        Versie {{ info.latest?.version }} is er wel, maar kan nog niet geïnstalleerd worden. De app werkt vanzelf bij zodra dat kan.
      </HintText>
      <HintText v-else-if="info.update.status === 'done'">
        Klaar op {{ info.update.finishedAt ? stamp(info.update.finishedAt) : '' }} (was {{ info.update.fromVersion }}): {{ info.update.message }}
      </HintText>
      <HintText v-else>
        Mislukt{{ info.update.finishedAt ? ` op ${stamp(info.update.finishedAt)}` : '' }}: {{ info.update.message }}
      </HintText>
    </template>

    <ActionRow>
      <AppButton
        variant="primary"
        :disabled="busy || running"
        @click="update"
      >
        <AppIcon name="download" /> Nu bijwerken
      </AppButton>
      <AppButton
        :disabled="busy"
        @click="lookForRelease"
      >
        <AppIcon name="refresh" /> Controleren
      </AppButton>
    </ActionRow>
    <HintText>
      De server werkt zichzelf ook elke 15 minuten bij. Met deze knop gaat het direct. Vraagt het beheerderswachtwoord.
    </HintText>
    <PasswordDialog />
  </template>
</template>
