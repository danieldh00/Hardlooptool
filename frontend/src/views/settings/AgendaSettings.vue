<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { onMounted, onUnmounted, reactive, ref } from 'vue'

import {
  cancelAgendaSetup,
  disconnectAgenda,
  fetchAgendaStatus,
  fetchCalendarPath,
  pollAgendaSetup,
  saveAgendaConfig,
  startAgendaSetup,
  syncAgenda,
  type AgendaPoll,
  type AgendaSetup,
  type AgendaStatus,
} from '@/api/agenda'
import { ApiError, messageOf } from '@/api/errors'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { showToast } from '@/composables/useAppState'
import { formatDay, formatTime, formatDate } from '@/domain/app-data'
import { session } from '@/session'

/** Settings > "Agenda": the secret calendar feed to subscribe to, and the shared Microsoft 365 calendar. */
const feedUrl = ref('')
const feedState = ref<'loading' | 'ready' | 'failed'>('loading')
const status = ref<AgendaStatus | null>(null)
const statusFailed = ref(false)
const mailbox = ref('')
const manual = reactive({ tenantId: '', clientId: '', clientSecret: '', mailbox: '' })
const setup = ref<AgendaSetup | null>(null)
const setupMessage = ref('')
const setupFailed = ref(false)
const busy = ref(false)
let alive = true
onUnmounted(() => {
  alive = false
})

async function loadFeed(): Promise<void> {
  try {
    feedUrl.value = new URL(await fetchCalendarPath(), location.href).href
    feedState.value = 'ready'
  } catch {
    feedState.value = 'failed'
  }
}

async function loadStatus(): Promise<void> {
  try {
    status.value = await fetchAgendaStatus()
    statusFailed.value = false
  } catch {
    statusFailed.value = true
  }
}

onMounted(() => {
  if (!session.user) return
  void loadFeed()
  void loadStatus()
})

async function copy(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    showToast(done)
  } catch {
    showToast('Kopiëren lukte niet')
  }
}

async function sync(): Promise<void> {
  try {
    const result = await syncAgenda()
    showToast(`Agenda bijgewerkt (${String(result.created ?? 0)} nieuw, ${String(result.updated ?? 0)} gewijzigd, ${String(result.deleted ?? 0)} weg)`)
  } catch (error) {
    showToast(messageOf(error, 'Bijwerken lukte niet'))
  }
  await loadStatus()
}

async function disconnect(): Promise<void> {
  if (!(await ask({ title: 'Agenda ontkoppelen?', text: 'Toekomstige trainingsafspraken gaan uit de agenda.', yes: 'Ontkoppelen', danger: true }))) return
  try {
    const { left = 0 } = await disconnectAgenda()
    showToast(left === 0 ? 'Agenda ontkoppeld' : `Ontkoppeld, maar ${left === 1 ? '1 afspraak staat' : `${String(left)} afspraken staan`} nog in de agenda`)
  } catch (error) {
    showToast(messageOf(error, 'Ontkoppelen lukte niet'))
  }
  await loadStatus()
}

async function saveManual(): Promise<void> {
  busy.value = true
  try {
    const result = await saveAgendaConfig({ ...manual })
    showToast(`Gekoppeld${result.calendar ? ` met agenda "${result.calendar}"` : ''}`)
    await loadStatus()
  } catch (error) {
    showToast(messageOf(error, 'Koppelen mislukt'))
  } finally {
    busy.value = false
  }
}

/** One check of the sign-in; null when the request got lost (on a phone you switch to another app to sign in). */
async function pollOnce(id: string): Promise<AgendaPoll | null> {
  try {
    return await pollAgendaSetup(id)
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) return null
    throw error
  }
}

function setupDone(organization?: string | null): void {
  showToast(`Agenda gekoppeld${organization ? ` (${organization})` : ''}`)
  setup.value = null
  setupMessage.value = ''
}

/** Log in with a Microsoft code; the server then creates the app registration, the secret and the permission. */
async function startSetup(): Promise<void> {
  busy.value = true
  setupFailed.value = false
  let id = ''
  try {
    const started = await startAgendaSetup(mailbox.value)
    id = started.id
    setup.value = started
    setupMessage.value = 'Wachten op je inlog bij Microsoft…'
    const deadline = Date.now() + started.expiresIn * 1000
    let missed = false
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, started.interval * 1000))
      if (!alive) {
        await cancelAgendaSetup(id).catch(() => undefined)
        return
      }
      const result = await pollOnce(id)
      if (result === null) missed = true
      if (result === null || result.status === 'pending') continue
      if (result.status === 'done') {
        setupDone(result.organization)
        await loadStatus()
        return
      }
      // The answer that got lost may have been the good one: then the calendar is linked and the code is used up.
      if (result.status === 'expired' && missed) {
        await loadStatus()
        if (status.value?.configured) {
          setupDone()
          return
        }
      }
      throw new Error(result.message ?? 'De inlog is niet gelukt.')
    }
    throw new Error('De code is verlopen. Start opnieuw.')
  } catch (error) {
    setup.value = null
    setupFailed.value = true
    setupMessage.value = messageOf(error, error instanceof Error ? error.message : 'Inrichten mislukt')
    if (id) await cancelAgendaSetup(id).catch(() => undefined)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HintText>
    Abonneer je op je planning in de agenda van je telefoon of computer (of als kalender in Home Assistant). Wordt elk uur bijgewerkt.
  </HintText>
  <div class="calendar-info">
    <HintText v-if="!session.user">
      Log in om de agendalink te zien.
    </HintText>
    <HintText v-else-if="feedState === 'loading'">
      Link ophalen…
    </HintText>
    <HintText v-else-if="feedState === 'failed'">
      Agendalink niet beschikbaar (offline?).
    </HintText>
    <template v-else>
      <input
        class="calendar-url"
        readonly
        :value="feedUrl"
        aria-label="Agendalink"
      >
      <ActionRow>
        <AppButton :href="feedUrl.replace(/^https?:/, 'webcal:')">
          <AppIcon name="calendar" /> Abonneren
        </AppButton>
        <AppButton @click="copy(feedUrl, 'Link gekopieerd')">
          Link kopiëren
        </AppButton>
      </ActionRow>
      <HintText>Houd deze link voor jezelf: iedereen met de link ziet je planning.</HintText>
    </template>
  </div>

  <SubHeading>Gezamenlijke agenda (Microsoft 365)</SubHeading>
  <div class="graph-info">
    <HintText v-if="!session.user">
      Log in om de agenda te koppelen.
    </HintText>
    <HintText v-else-if="statusFailed">
      Status niet beschikbaar (offline?).
    </HintText>
    <HintText v-else-if="!status">
      Status ophalen…
    </HintText>
    <template v-else-if="status.configured">
      <p class="small">
        Gekoppeld met <strong>{{ status.mailbox }}</strong>. {{ status.events }} afspraak{{ status.events === 1 ? '' : 'en' }} bijgehouden.
        <template v-if="status.lastSync">
          Laatst bijgewerkt: {{ formatDate(status.lastSync) }} {{ formatTime(status.lastSync) }}.
        </template>
        <template v-if="status.secretExpires">
          Clientgeheim geldig tot {{ formatDay(status.secretExpires) }}.
        </template>
      </p>
      <p
        v-if="status.lastError"
        class="error small"
      >
        Laatste fout ({{ formatTime(status.lastError.at) }}): {{ status.lastError.message }}
      </p>
      <ActionRow>
        <AppButton @click="sync">
          <AppIcon name="refresh" /> Nu bijwerken
        </AppButton>
        <AppButton
          v-if="status.source === 'app'"
          @click="disconnect"
        >
          Ontkoppelen
        </AppButton>
      </ActionRow>
    </template>
    <template v-else>
      <HintText>
        Zet je geplande trainingen automatisch in een Microsoft 365-agenda, bijvoorbeeld jullie gezamenlijke. Vul het e-mailadres van die agenda in en log in met een beheerder van jullie Microsoft 365; de app maakt dan zelf de koppeling aan.
      </HintText>
      <form
        class="graph-auto"
        @submit.prevent="startSetup"
      >
        <FormField
          v-model="mailbox"
          label="E-mailadres van de agenda"
          name="mailbox"
          type="email"
          autocomplete="off"
          required
        />
        <AppButton
          variant="primary"
          type="submit"
          :disabled="busy"
        >
          Inrichten met Microsoft
        </AppButton>
      </form>
      <AppCard
        v-if="setup"
        class="graph-login"
      >
        <p class="small">
          Open <a
            class="graph-link"
            :href="setup.verificationUri"
            target="_blank"
            rel="noopener"
          >microsoft.com/devicelogin</a>, vul deze code in en log in als beheerder:
        </p>
        <p class="graph-code">
          {{ setup.userCode }}
        </p>
        <ActionRow>
          <AppButton
            size="small"
            @click="copy(setup.userCode, 'Code gekopieerd')"
          >
            Code kopiëren
          </AppButton>
        </ActionRow>
      </AppCard>
      <p :class="['graph-state', 'small', 'muted', { error: setupFailed }]">
        {{ setupMessage }}
      </p>
      <details>
        <summary class="small">
          Handmatig instellen
        </summary>
        <HintText>Met een eigen app-registratie met de machtiging Calendars.ReadWrite (zie de documentatie).</HintText>
        <form
          class="graph-form"
          @submit.prevent="saveManual"
        >
          <FormField
            v-model="manual.tenantId"
            label="Tenant (id of domein)"
            name="tenantId"
            autocomplete="off"
            required
            placeholder="bijv. contoso.onmicrosoft.com"
          />
          <FormField
            v-model="manual.clientId"
            label="Client-id"
            name="clientId"
            autocomplete="off"
            required
            placeholder="00000000-0000-0000-0000-000000000000"
          />
          <FormField
            v-model="manual.clientSecret"
            label="Clientgeheim"
            name="clientSecret"
            type="password"
            autocomplete="off"
            required
          />
          <FormField
            v-model="manual.mailbox"
            label="E-mailadres van de agenda"
            name="mailbox"
            type="email"
            autocomplete="off"
            required
          />
          <AppButton
            type="submit"
            :disabled="busy"
          >
            Koppelen
          </AppButton>
        </form>
      </details>
    </template>
  </div>
</template>
