<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'

import { prompt } from './passwordPrompt'

/** Own dialog for the admin password (the browser's prompt() would show it on screen). */
const dialog = ref<HTMLDialogElement | null>(null)
const password = ref('')

watch(prompt, async (value) => {
  await nextTick()
  if (value && dialog.value && !dialog.value.open) {
    password.value = ''
    dialog.value.showModal()
    dialog.value.querySelector('input')?.focus()
  }
})

function finish(answer: string | null): void {
  const current = prompt.value
  dialog.value?.close()
  password.value = ''
  current?.resolve(answer)
}
</script>

<template>
  <dialog
    ref="dialog"
    class="password-dialog"
    @cancel.prevent="finish(null)"
  >
    <form @submit.prevent="finish(password)">
      <h3>{{ prompt?.title }}</h3>
      <FormField
        v-model="password"
        label="Beheerderswachtwoord"
        type="password"
        name="password"
        autocomplete="current-password"
        required
      />
      <div class="actions">
        <AppButton
          variant="primary"
          type="submit"
        >
          Bevestigen
        </AppButton>
        <AppButton @click="finish(null)">
          Annuleren
        </AppButton>
      </div>
    </form>
  </dialog>
</template>
