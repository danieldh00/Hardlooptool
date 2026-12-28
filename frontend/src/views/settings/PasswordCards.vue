<script setup lang="ts">
import { reactive } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'

/** The three forms for the admin password of API access: first-time setup, unlock (with forgotten-password reset) and change. */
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
    title="Beheerderswachtwoord instellen"
  >
    <HintText>
      Eenmalig. Met dit wachtwoord open je dit beheer en bevestig je elke wijziging. Inloggen in de app verandert niet. Bevestig met het wachtwoord van je account.
    </HintText>
    <form
      class="access-form"
      @submit.prevent="submit"
    >
      <FormField
        v-model="form.accessCode"
        label="Wachtwoord van je account"
        type="password"
        name="accessCode"
        autocomplete="current-password"
        required
      />
      <FormField
        v-model="form.newPassword"
        label="Nieuw beheerderswachtwoord (min. 12 tekens)"
        type="password"
        name="newPassword"
        autocomplete="new-password"
        minlength="12"
        required
      />
      <FormField
        v-model="form.repeat"
        label="Herhaal beheerderswachtwoord"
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
        label="Beheerderswachtwoord"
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
    <details class="more">
      <summary>Beheerderswachtwoord vergeten?</summary>
      <HintText>
        Stel een nieuw beheerderswachtwoord in met het wachtwoord van je account. <strong>Alle API-tokens worden dan ingetrokken</strong>; maak daarna een nieuw token voor het dashboard.
      </HintText>
      <form
        class="access-form"
        @submit.prevent="emit('reset', resetForm.accessCode, resetForm.newPassword, resetForm.repeat)"
      >
        <FormField
          v-model="resetForm.accessCode"
          label="Wachtwoord van je account"
          type="password"
          name="accessCode"
          autocomplete="current-password"
          required
        />
        <FormField
          v-model="resetForm.newPassword"
          label="Nieuw beheerderswachtwoord (min. 12 tekens)"
          type="password"
          name="newPassword"
          autocomplete="new-password"
          minlength="12"
          required
        />
        <FormField
          v-model="resetForm.repeat"
          label="Herhaal beheerderswachtwoord"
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
    class="more"
  >
    <summary>Beheerderswachtwoord wijzigen</summary>
    <form
      class="access-form"
      @submit.prevent="submit"
    >
      <FormField
        v-model="form.password"
        label="Huidig beheerderswachtwoord"
        type="password"
        name="password"
        autocomplete="current-password"
        required
      />
      <FormField
        v-model="form.newPassword"
        label="Nieuw beheerderswachtwoord (min. 12 tekens)"
        type="password"
        name="newPassword"
        autocomplete="new-password"
        minlength="12"
        required
      />
      <FormField
        v-model="form.repeat"
        label="Herhaal nieuw beheerderswachtwoord"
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
