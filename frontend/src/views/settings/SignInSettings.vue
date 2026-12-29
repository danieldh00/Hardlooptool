<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import { endOtherSessions, updatePassword } from '@/api/auth'
import { pendingChanges } from '@/api/pending'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { showToast } from '@/composables/useAppState'
import { ask } from '@/composables/useAsk'
import { useSubmit } from '@/composables/useSubmit'
import { session, signOut } from '@/session'

/** Settings > "Jouw account": sign out, change the own password, and end the sessions on other devices. */
const router = useRouter()
const password = useSubmit()
const devices = useSubmit()

const form = reactive({ current_password: '', password: '', password_confirmation: '' })
const repeatError = ref('')

async function changePassword(): Promise<void> {
  repeatError.value = form.password === form.password_confirmation ? '' : 'De wachtwoorden zijn niet gelijk'
  if (repeatError.value) return
  if (!(await password.run(() => updatePassword({ ...form })))) return
  Object.assign(form, { current_password: '', password: '', password_confirmation: '' })
  showToast('Wachtwoord gewijzigd')
}

async function endOthers(): Promise<void> {
  if (!(await ask({ title: 'Overal elders uitloggen?', text: 'Op je andere toestellen moet je opnieuw inloggen. Dit toestel blijft ingelogd.', yes: 'Uitloggen' }))) return
  const ended = await devices.attempt(() => endOtherSessions())
  if (ended !== null) showToast('Je andere toestellen zijn uitgelogd')
}

async function leave(): Promise<void> {
  const text = pendingChanges() > 0 ? 'Er zijn wijzigingen die nog niet verstuurd zijn. Die blijven op dit toestel staan en gaan mee als je weer inlogt.' : 'Je trainingen blijven bewaard.'
  if (!(await ask({ title: 'Uitloggen op dit toestel?', text, yes: 'Uitloggen' }))) return
  if (await devices.run(() => signOut())) await router.replace('/login')
}
</script>

<template>
  <HintText v-if="!session.user">
    Log eerst in.
  </HintText>
  <template v-else>
    <p>Ingelogd als <b>{{ session.user.name }}</b>, {{ session.user.email }}.</p>
    <div class="sign-out">
      <AppButton
        variant="primary"
        :disabled="devices.busy.value"
        @click="leave"
      >
        Uitloggen
      </AppButton>
      <AppButton
        :disabled="devices.busy.value"
        @click="endOthers"
      >
        Overal elders uitloggen
      </AppButton>
    </div>
    <p
      v-if="devices.error.value"
      class="warning small"
      role="alert"
    >
      {{ devices.error.value }}
    </p>
    <HintText>Toestel kwijt? Kies Overal elders uitloggen en wijzig daarna je wachtwoord.</HintText>

    <SubHeading>Wachtwoord wijzigen</SubHeading>
    <HintText>Hiermee log je in. Je andere toestellen vragen daarna om het nieuwe wachtwoord.</HintText>
    <form
      class="access-form"
      @submit.prevent="changePassword"
    >
      <input
        class="visually-hidden"
        type="email"
        name="username"
        autocomplete="username"
        :value="session.user.email"
        readonly
        tabindex="-1"
        aria-hidden="true"
      >
      <FormField
        v-model="form.current_password"
        label="Huidig wachtwoord"
        type="password"
        name="current_password"
        autocomplete="current-password"
        required
        :error="password.fieldError('current_password')"
      />
      <FormField
        v-model="form.password"
        label="Nieuw wachtwoord (min. 12 tekens)"
        type="password"
        name="password"
        autocomplete="new-password"
        minlength="12"
        maxlength="72"
        required
        :error="password.fieldError('password')"
      />
      <FormField
        v-model="form.password_confirmation"
        label="Herhaal nieuw wachtwoord"
        type="password"
        name="password_confirmation"
        autocomplete="new-password"
        required
        :error="repeatError"
      />
      <p
        v-if="password.error.value && !Object.keys(password.fieldErrors.value).length"
        class="warning small"
        role="alert"
      >
        {{ password.error.value }}
      </p>
      <AppButton
        type="submit"
        :disabled="password.busy.value"
      >
        Wachtwoord wijzigen
      </AppButton>
    </form>
  </template>
</template>

<style scoped>
.sign-out { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin: var(--sp-4) 0; }
</style>
