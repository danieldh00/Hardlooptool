<script setup lang="ts">
import { reactive } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'

/** The three password forms of API access: first-time setup, unlock (with forgotten-password reset) and change. */
const props = defineProps<{ kind: 'setup' | 'unlock' | 'change' }>()
const emit = defineEmits<{
  setup: [accessCode: string, newPassword: string, repeat: string]
  unlock: [password: string]
  reset: [accessCode: string, newPassword: string, repeat: string]
  change: [password: string, newPassword: string, repeat: string]
}>()

const form = reactive({ accessCode: '', password: '', newPassword: '', repeat: '' })
const resetForm = reactive({ accessCode: '', newPassword: '', repeat: '' })

function submit(): void {
  if (props.kind === 'setup') emit('setup', form.accessCode, form.newPassword, form.repeat)
  else if (props.kind === 'unlock') emit('unlock', form.password)
  else emit('change', form.password, form.newPassword, form.repeat)
}
</script>

<template>
  <AppCard
    v-if="kind === 'setup'"
    title="Wachtwoord instellen"
  >
    <HintText>
      Eenmalig. Met dit wachtwoord log je voortaan in op elk toestel, open je dit beheer en bevestig je elke wijziging. Bevestig met de toegangscode van de app.
    </HintText>
    <form
      class="access-form"
      @submit.prevent="submit"
    >
      <FormField
        v-model="form.accessCode"
        label="Toegangscode van de app"
        type="password"
        name="accessCode"
        autocomplete="off"
        required
      />
      <FormField
        v-model="form.newPassword"
        label="Nieuw wachtwoord (min. 12 tekens)"
        type="password"
        name="newPassword"
        autocomplete="new-password"
        minlength="12"
        required
      />
      <FormField
        v-model="form.repeat"
        label="Herhaal wachtwoord"
        type="password"
        name="repeat"
        autocomplete="new-password"
        minlength="12"
        required
      />
      <AppButton
        variant="primary"
        type="submit"
      >
        Instellen
      </AppButton>
    </form>
  </AppCard>

  <AppCard
    v-else-if="kind === 'unlock'"
    title="Beheer ontgrendelen"
  >
    <form
      class="access-form"
      @submit.prevent="submit"
    >
      <FormField
        v-model="form.password"
        label="Wachtwoord"
        type="password"
        name="password"
        autocomplete="current-password"
        required
      />
      <AppButton
        variant="primary"
        type="submit"
      >
        Ontgrendelen
      </AppButton>
    </form>
    <details class="access-details">
      <summary>Wachtwoord vergeten?</summary>
      <HintText>
        Stel een nieuw wachtwoord in met de toegangscode. <strong>Alle API-tokens worden dan ingetrokken</strong>; maak daarna een nieuw token voor het dashboard.
      </HintText>
      <form
        class="access-form"
        @submit.prevent="emit('reset', resetForm.accessCode, resetForm.newPassword, resetForm.repeat)"
      >
        <FormField
          v-model="resetForm.accessCode"
          label="Toegangscode van de app"
          type="password"
          name="accessCode"
          autocomplete="off"
          required
        />
        <FormField
          v-model="resetForm.newPassword"
          label="Nieuw wachtwoord (min. 12 tekens)"
          type="password"
          name="newPassword"
          autocomplete="new-password"
          minlength="12"
          required
        />
        <FormField
          v-model="resetForm.repeat"
          label="Herhaal wachtwoord"
          type="password"
          name="repeat"
          autocomplete="new-password"
          minlength="12"
          required
        />
        <AppButton
          variant="danger"
          type="submit"
        >
          Resetten en tokens intrekken
        </AppButton>
      </form>
    </details>
  </AppCard>

  <details
    v-else
    class="access-details"
  >
    <summary>Wachtwoord wijzigen</summary>
    <form
      class="access-form"
      @submit.prevent="submit"
    >
      <FormField
        v-model="form.password"
        label="Huidig wachtwoord"
        type="password"
        name="password"
        autocomplete="current-password"
        required
      />
      <FormField
        v-model="form.newPassword"
        label="Nieuw wachtwoord (min. 12 tekens)"
        type="password"
        name="newPassword"
        autocomplete="new-password"
        minlength="12"
        required
      />
      <FormField
        v-model="form.repeat"
        label="Herhaal nieuw wachtwoord"
        type="password"
        name="repeat"
        autocomplete="new-password"
        minlength="12"
        required
      />
      <AppButton type="submit">
        Wijzigen
      </AppButton>
    </form>
  </details>
</template>
