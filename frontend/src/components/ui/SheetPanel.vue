<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { onBeforeUnmount, watch } from 'vue'

import { closeOnBack } from '@/composables/backCloses'

/** Bottom sheet for filters, choices and confirmations. Closes on the backdrop, the close button, Escape and the back button. */
const props = defineProps<{ open: boolean; title: string }>()
const emit = defineEmits<{ close: [] }>()

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}
let release: (() => void) | null = null
function letGo(): void {
  document.removeEventListener('keydown', onKey)
  release?.()
  release = null
}

watch(
  () => props.open,
  (open) => {
    letGo()
    if (!open) return
    document.addEventListener('keydown', onKey)
    release = closeOnBack(() => {
      emit('close')
    })
  },
  { immediate: true },
)
onBeforeUnmount(letGo)
</script>

<template>
  <div
    v-if="open"
    class="sheet-backdrop"
    data-layout-ignore
    @click.self="emit('close')"
  >
    <section
      class="sheet"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
    >
      <header>
        <h3>{{ title }}</h3>
        <button
          type="button"
          class="sheet-close"
          aria-label="Sluiten"
          @click="emit('close')"
        >
          <AppIcon name="close" />
        </button>
      </header>
      <slot />
    </section>
  </div>
</template>
