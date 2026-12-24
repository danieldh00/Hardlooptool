<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import { answer, askHost, question } from '@/composables/useAsk'

/** Yes/no question of the app, on top of whatever is open. Leaving the screen means no. */
const buttons = ref<HTMLElement | null>(null)
const route = useRoute()

onMounted(() => {
  askHost.value = true
})
onBeforeUnmount(() => {
  askHost.value = false
  answer(false)
})
watch(question, async (open) => {
  if (!open) return
  await nextTick()
  buttons.value?.querySelector<HTMLElement>('button:last-child')?.focus()
})
watch(
  () => route.fullPath,
  () => {
    answer(false)
  },
)
</script>

<template>
  <SheetPanel
    :open="question !== null"
    :title="question?.title ?? ''"
    class="ask"
    @close="answer(false)"
  >
    <template v-if="question">
      <p v-if="question.text">
        {{ question.text }}
      </p>
      <div
        ref="buttons"
        class="ask-buttons"
      >
        <AppButton
          :variant="question.danger ? 'danger' : 'primary'"
          @click="answer(true)"
        >
          {{ question.yes }}
        </AppButton>
        <AppButton @click="answer(false)">
          {{ question.no ?? 'Annuleren' }}
        </AppButton>
      </div>
    </template>
  </SheetPanel>
</template>
