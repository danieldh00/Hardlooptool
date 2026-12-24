<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, onMounted, ref } from 'vue'

import {
  changePassword,
  createToken,
  fetchAccessStatus,
  fetchAudit,
  fetchTokens,
  lockAccess,
  resetPassword,
  revokeToken,
  rotateToken,
  setPassword,
  unlockAccess,
  type AccessAudit,
  type AccessStatus,
  type AccessTokens,
  type CreatedToken,
} from '@/api/access'
import ChipTag from '@/components/ui/ChipTag.vue'
import { ApiError } from '@/api/errors'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { showToast } from '@/composables/useAppState'
import { formatDate, formatTime } from '@/domain/app-data'
import { session } from '@/session'

import PasswordCards from './settings/PasswordCards.vue'
import PasswordDialog from './settings/PasswordDialog.vue'
import { askPassword } from './settings/passwordPrompt'

/** "API-toegang" (#/settings/api): password, tokens for the dashboard (admin API) and the audit log. */
const SCOPE_LABEL: Record<string, string> = { read: 'Lezen', write: 'Lezen en schrijven' }
const ACTION_LABEL: Record<string, string> = {
  password_set: 'Wachtwoord ingesteld',
  password_changed: 'Wachtwoord gewijzigd',
  password_reset: 'Wachtwoord gereset met toegangscode',
  login: 'Ingelogd',
  login_rejected: 'Inloggen mislukt',
  password_rejected: 'Onjuist wachtwoord of toegangscode',
  unlocked: 'Beheer ontgrendeld',
  token_created: 'Token aangemaakt',
  token_rotated: 'Token geroteerd',
  token_revoked: 'Token ingetrokken',
  api_write: 'Wijziging via de API',
}

type State = 'loading' | 'login' | 'offline' | 'ready'
const state = ref<State>('loading')
const status = ref<AccessStatus | null>(null)
const data = ref<AccessTokens | null>(null)
const audit = ref<AccessAudit | null>(null)
const revealed = ref<{ created: CreatedToken; rotated: boolean } | null>(null)
const tokenForm = ref({ name: '', scope: 'read' })

const when = (ms: number | null | undefined): string => (ms ? `${formatDate(ms)} ${formatTime(ms)}` : 'nooit')
const active = computed(() => (data.value?.items ?? []).filter((token) => !token.revokedAt))
const revoked = computed(() => (data.value?.items ?? []).filter((token) => token.revokedAt))
const failure = (error: unknown): string => (error instanceof ApiError && error.status === 429 ? 'Te veel pogingen, probeer het over een kwartier opnieuw' : error instanceof ApiError ? error.userMessage : 'Mislukt')

async function load(): Promise<void> {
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
  if (status.value.passwordSet && status.value.unlocked) {
    try {
      ;[data.value, audit.value] = await Promise.all([fetchTokens(), fetchAudit()])
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) return load()
      showToast(failure(error))
      return
    }
  }
  state.value = 'ready'
}
onMounted(() => void load())

/** Runs an action, shows API errors as a toast and reloads on success. */
async function act(action: () => Promise<void>): Promise<void> {
  try {
    await action()
    await load()
  } catch (error) {
    showToast(failure(error))
  }
}

const mismatch = (a: string, b: string): boolean => {
  if (a === b) return false
  showToast('De wachtwoorden zijn niet gelijk')
  return true
}

const onSetup = (accessCode: string, newPassword: string, repeat: string): Promise<void> | undefined =>
  mismatch(newPassword, repeat)
    ? undefined
    : act(async () => {
        await setPassword({ accessCode, newPassword })
        showToast('Wachtwoord ingesteld: je kunt er voortaan mee inloggen')
      })

const onReset = async (accessCode: string, newPassword: string, repeat: string): Promise<void> => {
  if (mismatch(newPassword, repeat) || !(await ask({ title: 'Wachtwoord resetten?', text: 'Alle API-tokens worden ingetrokken.', yes: 'Resetten', danger: true }))) return
  await act(async () => {
    const result = await resetPassword({ accessCode, newPassword })
    showToast(`Wachtwoord gereset, ${String(result.revoked ?? 0)} token(s) ingetrokken`)
  })
}

const onChange = (password: string, newPassword: string, repeat: string): Promise<void> | undefined =>
  mismatch(newPassword, repeat)
    ? undefined
    : act(async () => {
        await changePassword({ password, newPassword })
        showToast('Wachtwoord gewijzigd')
      })

const onUnlock = (password: string): Promise<void> =>
  act(async () => {
    await unlockAccess(password)
  })

const lock = (): Promise<void> =>
  act(async () => {
    await lockAccess()
    revealed.value = null
  })

async function create(): Promise<void> {
  const password = await askPassword(`Token "${tokenForm.value.name}" aanmaken`)
  if (password === null) return
  await act(async () => {
    revealed.value = { created: await createToken({ ...tokenForm.value, password }), rotated: false }
    tokenForm.value = { name: '', scope: 'read' }
  })
}

async function change(id: string, kind: 'rotate' | 'revoke'): Promise<void> {
  const question =
    kind === 'rotate'
      ? { title: 'Token roteren?', text: 'Je krijgt een nieuw token en het huidige werkt direct niet meer.', yes: 'Roteren', danger: true }
      : { title: 'Token intrekken?', text: 'Dit token werkt direct niet meer.', yes: 'Intrekken', danger: true }
  if (!(await ask(question))) return
  const password = await askPassword(kind === 'rotate' ? 'Token roteren' : 'Token intrekken')
  if (password === null) return
  await act(async () => {
    if (kind === 'rotate') revealed.value = { created: await rotateToken(id, password), rotated: true }
    else {
      await revokeToken(id, password)
      showToast('Token ingetrokken')
    }
  })
}

async function copyToken(): Promise<void> {
  const token = revealed.value?.created.token
  if (!token) return
  try {
    await navigator.clipboard.writeText(token)
    showToast('Gekopieerd')
  } catch {
    showToast('Kopiëren lukte niet')
  }
}
</script>

<template>
  <section class="settings">
    <PageHeader
      title="API-toegang"
      back="Meer"
    />
    <HintText v-if="state === 'loading'">
      Laden…
    </HintText>
    <template v-else-if="state === 'login'">
      <p class="muted">
        Log eerst in met de toegangscode.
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
    <template v-else-if="status">
      <HintText>Tokens waarmee je dashboard de admin-API van deze app gebruikt. De app bewaart alleen een hash; het token zelf zie je één keer.</HintText>
      <PasswordCards
        v-if="!status.passwordSet"
        kind="setup"
        @setup="onSetup"
      />
      <PasswordCards
        v-else-if="!status.unlocked"
        kind="unlock"
        @unlock="onUnlock"
        @reset="onReset"
      />
      <template v-else-if="data && audit">
        <p class="small">
          <AppIcon name="unlock" /> Ontgrendeld tot {{ status.unlockedUntil ? formatTime(status.unlockedUntil) : '' }}. <AppButton
            size="small"
            @click="lock"
          >
            Vergrendelen
          </AppButton>
        </p>
        <AppCard
          v-if="revealed"
          class="token-reveal"
          role="status"
          :title="`${revealed.rotated ? 'Nieuw token na roteren' : 'Nieuw token'}: ${revealed.created.item.name}`"
        >
          <p class="small">
            <strong>Kopieer het nu: het wordt maar één keer getoond.</strong> Daarna zie je alleen nog <code>{{ revealed.created.item.hint }}</code>.
            <template v-if="revealed.rotated">
              Het oude token werkt vanaf nu niet meer: zet dit nieuwe token meteen in het dashboard.
            </template>
          </p>
          <input
            class="calendar-url token-value"
            readonly
            :value="revealed.created.token"
            aria-label="Nieuw token"
          >
          <ActionRow>
            <AppButton
              variant="primary"
              @click="copyToken"
            >
              Kopiëren
            </AppButton>
            <AppButton @click="revealed = null">
              Bewaard
            </AppButton>
          </ActionRow>
        </AppCard>
        <h3>Nieuw token</h3>
        <AppCard
          as="form"
          class="access-form"
          @submit.prevent="create"
        >
          <FormField
            v-model="tokenForm.name"
            label="Naam"
            name="name"
            maxlength="60"
            placeholder="bv. Dashboard"
            required
          />
          <ListRow
        v-model="tokenForm.scope"
            type="radio"
            name="scope"
            value="read"
            label="Lezen"
            hint="Alleen ophalen (meta, trainingen, geschiedenis…)."
          />
          <ListRow
        v-model="tokenForm.scope"
            type="radio"
            name="scope"
            value="write"
            label="Lezen en schrijven"
            hint="Ook aanmaken, wijzigen en verwijderen."
          />
          <AppButton
            variant="primary"
            type="submit"
          >
            Token aanmaken
          </AppButton>
        </AppCard>
        <h3>Actieve tokens ({{ active.length }})</h3>
        <HintText v-if="!active.length">
          Nog geen tokens. Zonder actief token bestaat de admin-API niet (404).
        </HintText>
        <AppCard
          v-for="token in active"
          :key="token.id"
          class="token-row"
        >
          <div class="section-head">
            <strong>{{ token.name }}</strong>
            <ChipTag>{{ SCOPE_LABEL[token.scope] ?? token.scope }}</ChipTag>
          </div>
          <p class="small muted">
            Token <code>{{ token.hint }}</code> · aangemaakt {{ when(token.createdAt) }}<br>
            Laatst gebruikt: {{ when(token.lastUsedAt) }} · laatst gesynct: {{ when(token.lastSyncAt) }}
          </p>
          <ActionRow>
            <AppButton
              size="small"
              @click="change(token.id, 'rotate')"
            >
              Roteren
            </AppButton>
            <AppButton
              size="small"
              variant="danger"
              @click="change(token.id, 'revoke')"
            >
              Intrekken
            </AppButton>
          </ActionRow>
        </AppCard>
        <AppCard v-if="data.env.length">
          <strong>Terugval uit de serverconfiguratie</strong>
          <p class="small muted">
            {{ data.env.map((token) => SCOPE_LABEL[token.scope] ?? token.scope).join(' en ') }}-token uit <code>.env</code> of een secret werkt nog. Niet meer nodig zodra het dashboard een token van hier gebruikt; laat het dan leeg bij een volgende installatie.
          </p>
        </AppCard>
        <details
          v-if="revoked.length"
          class="more"
        >
          <summary>Ingetrokken ({{ revoked.length }})</summary>
          <p
            v-for="token in revoked"
            :key="token.id"
            class="small muted"
          >
            {{ token.name }} <code>{{ token.hint }}</code> · ingetrokken {{ when(token.revokedAt) }}<template v-if="token.rotatedTo"> (geroteerd)</template>
          </p>
        </details>
        <ActionRow>
          <AppButton to="/settings/koppeling">
            <AppIcon name="plug" /> Koppeling testen
          </AppButton>
        </ActionRow>
        <details class="more">
          <summary>Auditlog (laatste {{ audit.items.length }})</summary>
          <HintText v-if="!audit.items.length">
            Nog leeg.
          </HintText>
          <p
            v-for="(entry, index) in audit.items"
            :key="index"
            class="small"
          >
            <span class="muted">{{ when(entry.ts) }}</span> · {{ ACTION_LABEL[entry.action] ?? entry.action }}<template v-if="entry.target"> · {{ entry.target }}</template><template v-if="entry.status"> · {{ entry.status }}</template><br><span class="muted">{{ entry.actor ?? '' }}</span>
          </p>
        </details>
        <PasswordCards
          kind="change"
          @change="onChange"
        />
      </template>
    </template>
    <PasswordDialog />
  </section>
</template>
