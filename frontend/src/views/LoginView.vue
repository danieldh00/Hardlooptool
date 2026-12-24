<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ScreenScene from '@/components/ScreenScene.vue'
import AppButton from '@/components/ui/AppButton.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { login } from '@/api/auth'
import { useSubmit } from '@/composables/useSubmit'
import { refreshSession, safeRedirect } from '@/session'

/** Sign-in with e-mail and password. Same look as the legacy PWA login card. */
const route = useRoute()
const router = useRouter()
const { busy, error, fieldError, run } = useSubmit()

const email = ref('')
const password = ref('')
const remember = ref(false)

async function submit(): Promise<void> {
  const ok = await run(async () => {
    await login(email.value, password.value, remember.value)
    await refreshSession()
  })
  password.value = ''
  if (!ok) return
  await router.replace(safeRedirect(route.query.terug))
}
</script>

<template>
  <ScreenScene
    class="login-scene"
    sport="run"
    title="Inloggen"
    :effort="0.6"
  >
    Workout tracker
    <strong>Klaar om te beginnen?</strong>
  </ScreenScene>
  <form
    class="login"
    novalidate
    @submit.prevent="submit"
  >
    <input
      id="email"
      v-model="email"
      type="email"
      autocomplete="username"
      placeholder="E-mailadres"
      aria-label="E-mailadres"
      required
    >
    <p
      v-if="fieldError('email')"
      class="error"
    >
      {{ fieldError('email') }}
    </p>
    <input
      id="password"
      v-model="password"
      type="password"
      autocomplete="current-password"
      placeholder="Wachtwoord"
      aria-label="Wachtwoord"
      required
    >
    <p
      v-if="fieldError('password')"
      class="error"
    >
      {{ fieldError('password') }}
    </p>
    <ListRow
        v-model="remember"
      type="checkbox"
      label="Ingelogd blijven"
      hint="90 dagen op dit toestel"
    />
    <AppButton
      variant="primary"
      type="submit"
      :disabled="busy"
    >
      Inloggen
    </AppButton>
    <p
      v-if="error && !fieldError('email') && !fieldError('password')"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
  </form>
</template>
