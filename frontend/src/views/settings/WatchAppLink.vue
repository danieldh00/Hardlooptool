<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { messageOf } from '@/api/errors'
import { claimWatch, fetchWatchApp, removeWatch, type WatchApp } from '@/api/watch-app'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import { ask } from '@/composables/useAsk'
import { showToast } from '@/composables/useAppState'

/** Settings > "Garmin": links the app on the watch with the code it shows. */
const status = ref<WatchApp | null>(null)
const code = ref('')
const busy = ref(false)

const since = computed(() => {
  const at = status.value?.pairedAt
  return at ? new Date(at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
})

onMounted(async () => {
  try {
    status.value = await fetchWatchApp()
  } catch {
    /* the part stays away; the page already tells when the server is out of reach */
  }
})

async function link(): Promise<void> {
  busy.value = true
  try {
    // The phone may put a space between the digits.
    status.value = await claimWatch(code.value.replace(/\s/g, ''))
    code.value = ''
    showToast('Horloge gekoppeld')
  } catch (error) {
    showToast(messageOf(error, 'Koppelen mislukt'))
  } finally {
    busy.value = false
  }
}

async function unlink(): Promise<void> {
  if (!(await ask({ title: 'Horloge ontkoppelen?', yes: 'Ontkoppelen', danger: true }))) return
  try {
    status.value = await removeWatch()
    showToast('Horloge ontkoppeld')
  } catch (error) {
    showToast(messageOf(error, 'Ontkoppelen mislukt'))
  }
}
</script>

<template>
  <form
    v-if="status"
    class="watch-app"
    @submit.prevent="link"
  >
    <h3>App op je horloge</h3>
    <template v-if="since">
      <HintText>Gekoppeld sinds {{ since }}. Je training van vandaag en je routes staan in de app op je horloge.</HintText>
      <ActionRow>
        <AppButton @click="unlink">
          Ontkoppelen
        </AppButton>
      </ActionRow>
    </template>
    <template v-else>
      <HintText>Open Workout tracker op je Garmin en typ hier de code over.</HintText>
      <FormField
        v-model="code"
        label="Code op je horloge"
        name="watchCode"
        inputmode="numeric"
        autocomplete="off"
        maxlength="7"
        required
      />
      <ActionRow>
        <AppButton
          variant="primary"
          type="submit"
          :disabled="busy"
        >
          Koppelen
        </AppButton>
      </ActionRow>
    </template>
  </form>
</template>

<style scoped>
.watch-app {
  margin-top: var(--sp-6);
}
</style>
