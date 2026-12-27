<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'

import { createAccount, fetchAccounts, type Account } from '@/api/accounts'
import { messageOf } from '@/api/errors'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { useSubmit } from '@/composables/useSubmit'
import { session } from '@/session'

/** Settings > "Accounts": who can sign in, and a form to create an account for someone else. */
const accounts = ref<Account[] | null>(null)
const loadError = ref('')
const created = ref<Account | null>(null)
const form = reactive({ name: '', email: '', password: '', current_password: '' })
const { busy, error, fieldErrors, fieldError, run } = useSubmit()

onMounted(async () => {
  try {
    accounts.value = await fetchAccounts()
  } catch (reason) {
    loadError.value = messageOf(reason, 'De accounts laden lukte niet.')
  }
})

async function submit(): Promise<void> {
  created.value = null
  await run(async () => {
    const account = await createAccount({ ...form })
    created.value = account
    accounts.value = [...(accounts.value ?? []), account]
    Object.assign(form, { name: '', email: '', password: '' })
  })
  form.current_password = ''
}
</script>

<template>
  <HintText v-if="loadError">
    {{ loadError }}
  </HintText>
  <HintText v-else-if="!accounts">
    Laden…
  </HintText>
  <ul
    v-else
    class="accounts"
  >
    <li
      v-for="account in accounts"
      :key="account.id"
    >
      <b>{{ account.name }}</b>
      <small>{{ account.id === session.user?.id ? 'dit ben jij' : account.email }}</small>
    </li>
  </ul>

  <SubHeading>Account toevoegen</SubHeading>
  <HintText>Iedereen met een account ziet en wijzigt dezelfde trainingen en planning. De atleet en de Apple Watch stelt ieder zelf in.</HintText>
  <form
    class="access-form"
    @submit.prevent="submit"
  >
    <FormField
      v-model="form.name"
      label="Naam"
      name="name"
      autocomplete="off"
      maxlength="255"
      required
      :error="fieldError('name')"
    />
    <FormField
      v-model="form.email"
      label="E-mailadres"
      name="email"
      type="email"
      autocomplete="off"
      required
      :error="fieldError('email')"
    />
    <FormField
      v-model="form.password"
      label="Wachtwoord voor dit account"
      name="password"
      autocomplete="off"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      minlength="12"
      maxlength="72"
      required
      :error="fieldError('password')"
    />
    <HintText>Minstens 12 tekens. Je ziet wat je typt, zodat je het kunt doorgeven.</HintText>
    <FormField
      v-model="form.current_password"
      label="Je eigen wachtwoord, ter controle"
      name="current_password"
      type="password"
      autocomplete="current-password"
      required
      :error="fieldError('current_password')"
    />
    <p
      v-if="error && !Object.keys(fieldErrors).length"
      class="warning small"
      role="alert"
    >
      {{ error }}
    </p>
    <AppButton
      variant="primary"
      type="submit"
      :disabled="busy"
    >
      Account aanmaken
    </AppButton>
  </form>
  <p
    role="status"
    class="small"
  >
    <template v-if="created">
      Het account voor {{ created.name }} is klaar. Inloggen kan nu met {{ created.email }} en het wachtwoord dat je net koos.
    </template>
  </p>
</template>

<style scoped>
.accounts { margin: 0; padding: 0; list-style: none; }
.accounts li { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-3); padding: 14px 0; border-bottom: 1px solid var(--line); }
.accounts small { color: var(--muted); overflow-wrap: anywhere; text-align: right; }
</style>
