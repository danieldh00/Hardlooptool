<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { onBeforeUnmount, watch } from 'vue'

/** Bottom sheet for filters, choices and confirmations. Closes on the backdrop, the close button and Escape. */
const props = defineProps<{ open: boolean; title: string }>()
const emit = defineEmits<{ close: [] }>()

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

watch(
  () => props.open,
  (open) => {
    if (open) document.addEventListener('keydown', onKey)
    else document.removeEventListener('keydown', onKey)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
})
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
