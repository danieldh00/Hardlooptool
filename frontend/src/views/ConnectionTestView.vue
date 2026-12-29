<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { onMounted, ref } from 'vue'

import { fetchAccessStatus, fetchOverview, probeAdminApi, type AccessOverview, type AccessStatus, type Reachability } from '@/api/access'
import { ApiError } from '@/api/errors'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { showToast } from '@/composables/useAppState'
import { formatDate, formatTime } from '@/domain/app-data'
import { session } from '@/session'

/** "Koppeling testen" (#/settings/koppeling): is the admin API reachable, what does the dashboard see. */
type State = 'loading' | 'login' | 'offline' | 'locked' | 'ready'
const state = ref<State>('loading')
const status = ref<AccessStatus | null>(null)
const info = ref<AccessOverview | null>(null)
const reach = ref<Reachability | null>(null)
const token = ref('')
const probeText = ref('')
const baseUrl = new URL('api/admin/v1', location.href).href
const ICONS = { ok: 'check', off: 'dot', access: 'lock', warn: 'alert' }

const when = (ms: number | null | undefined): string => (ms ? `${formatDate(ms)} ${formatTime(ms)}` : 'nooit')
const rights = (c: AccessOverview['collections'][number]): string => ['lezen', c.creatable ? 'aanmaken' : '', c.writable ? 'wijzigen' : '', c.deletable ? 'verwijderen' : ''].filter(Boolean).join(', ')

async function load(): Promise<void> {
  state.value = 'loading'
  if (!session.user) {
    state.value = 'login'
    return
  }
  try {
    status.value = await fetchAccessStatus()
  } catch (error) {
    state.value = error instanceof ApiError && error.status === 401 ? 'login' : 'offline'
    return
  }
  if (!status.value.passwordSet || !status.value.unlocked) {
    state.value = 'locked'
    return
  }
  try {
    ;[info.value, reach.value] = await Promise.all([fetchOverview(), probeAdminApi()])
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return load()
    showToast(error instanceof ApiError ? error.userMessage : 'Testen mislukt')
    return
  }
  state.value = 'ready'
}
onMounted(() => void load())

async function copyBase(): Promise<void> {
  try {
    await navigator.clipboard.writeText(baseUrl)
    showToast('Gekopieerd')
  } catch {
    showToast('Kopiëren lukte niet')
  }
}

async function testToken(): Promise<void> {
  if (!token.value) return
  probeText.value = 'Bezig…'
  const result = await probeAdminApi(token.value.trim())
  token.value = ''
  if (result.status === 200) probeText.value = `Token werkt: contract ${result.meta?.contractVersion ?? '?'}, ${String(result.meta?.collections.length ?? 0)} collecties.`
  else if (result.status === 401) probeText.value = 'Token wordt geweigerd (ingetrokken, geroteerd of verkeerd gekopieerd).'
  else if (result.state === 'access') probeText.value = 'Cloudflare Access houdt dit verzoek tegen; test vanaf het dashboard met het service token.'
  else probeText.value = `HTTP ${String(result.status)}`
}
</script>

<template>
  <section class="settings">
    <PageHeader
      title="Koppeling testen"
      back="API-toegang"
      back-to="/settings/api"
    />
    <HintText v-if="state === 'loading'">
      Testen…
    </HintText>
    <template v-else-if="state === 'login'">
      <p class="muted">
        Log eerst in.
      </p>
      <ActionRow>
        <AppButton
          variant="primary"
          to="/login"
        >
          Inloggen
        </AppButton>
      </ActionRow>
    </template>
    <p
      v-else-if="state === 'offline'"
      class="muted"
    >
      Niet bereikbaar (offline?).
    </p>
    <template v-else-if="state === 'locked'">
      <p class="muted">
        {{ status?.passwordSet ? 'Ontgrendel eerst het beheer bij API-toegang.' : 'Stel eerst een beheerderswachtwoord in bij API-toegang.' }} Daarna kun je hier testen.
      </p>
      <ActionRow>
        <AppButton
          variant="primary"
          to="/settings/api"
        >
          Naar API-toegang
        </AppButton>
      </ActionRow>
    </template>
    <template v-else-if="info && reach">
      <AppCard>
        <p><strong><AppIcon :name="info.enabled ? 'check' : 'dot'" /> {{ info.enabled ? 'Admin-API staat aan' : 'Admin-API staat uit' }}</strong></p>
        <p class="small">
          <AppIcon :name="ICONS[reach.state]" /> {{ reach.text }}
        </p>
        <p class="small muted">
          Basis-URL voor het dashboard:
        </p>
        <input
          class="calendar-url"
          readonly
          :value="baseUrl"
          aria-label="Basis-URL admin-API"
        >
        <ActionRow>
          <AppButton
            size="small"
            @click="copyBase"
          >
            URL kopiëren
          </AppButton>
        </ActionRow>
      </AppCard>
      <AppCard>
        <p class="small">
          App-versie <strong>{{ info.appVersion }}</strong>, contract <strong>{{ info.contractVersion }}</strong>
        </p>
        <p class="small">
          Dashboard laatst gesynct: <strong>{{ when(info.lastSyncAt) }}</strong><br>
          API laatst gebruikt: {{ when(info.lastUsedAt) }}, actieve tokens: {{ info.activeTokens }}<template v-if="info.envTokens.length"> (+ {{ info.envTokens.length }} uit serverconfiguratie)</template>
        </p>
      </AppCard>
      <h3>Gepubliceerde collecties</h3>
      <table class="access-table">
        <thead>
          <tr><th>Collectie</th><th>Records</th><th>Rechten</th></tr>
        </thead>
        <tbody>
          <tr
            v-for="collection in info.collections"
            :key="collection.name"
          >
            <td>{{ collection.label ?? collection.name }}<br><code class="small">{{ collection.name }}</code></td>
            <td>{{ collection.count }}</td>
            <td class="small">
              {{ rights(collection) }}
            </td>
          </tr>
        </tbody>
      </table>
      <h3>Test met een token</h3>
      <HintText>Optioneel: plak een token om te zien wat het dashboard krijgt. Het token gaat alleen van dit toestel naar deze app en wordt niet bewaard.</HintText>
      <form
        class="access-form"
        @submit.prevent="testToken"
      >
        <input
          v-model="token"
          class="calendar-url"
          type="password"
          name="token"
          placeholder="hlt_…"
          autocomplete="off"
          aria-label="Token om te testen"
        >
        <ActionRow>
          <AppButton type="submit">
            Testen
          </AppButton>
        </ActionRow>
      </form>
      <div class="probe-result">
        <p
          v-if="probeText"
          class="small"
        >
          {{ probeText }}
        </p>
      </div>
      <ActionRow>
        <AppButton @click="load">
          <AppIcon name="refresh" /> Opnieuw testen
        </AppButton>
      </ActionRow>
    </template>
  </section>
</template>
