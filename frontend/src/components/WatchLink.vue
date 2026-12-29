<script setup lang="ts">
import { computed } from 'vue'

import AppIcon from '@/components/ui/AppIcon.vue'

import { online, showToast, syncNow } from '@/composables/useAppState'
import { runners } from '@/composables/useRunners'
import { byTime, isDuo } from '@/domain/duo'
import { sportOf } from '@/domain/sport'
import { Store } from '@/domain/storage'
import { findPreset, toWatchPlan } from '@/domain/workout'

/**
 * Link to the Apple `.workout` file of a training. `id` is an own training or 'preset-<presetId>'.
 * On click the training is synced first when the server does not know it yet.
 */
const props = defineProps<{ id: string; small?: boolean }>()

const state = computed(() => {
  const record = props.id.startsWith('preset-') ? null : Store.trainings.get(props.id)
  const sent = Store.watchSent()[props.id]
  if (!sent) return ''
  return record && sent !== record.updatedAt ? ' (gewijzigd)' : ' ✓'
})

// Presets only exist in the SPA, so their plan travels in the query; own trainings are read from the server.
const href = computed(() => {
  const base = `/api/watch/${encodeURIComponent(props.id)}.workout`
  if (!props.id.startsWith('preset-')) return base
  const preset = findPreset(props.id.slice(7))
  if (!preset) return base
  const bytes = new TextEncoder().encode(JSON.stringify(toWatchPlan(runners.value && isDuo(preset) ? byTime(preset) : preset)))
  const encoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  return `${base}?plan=${encoded}`
})

/** The server only makes the file for a run (the rest of the format is not known). */
const isRun = computed(() => sportOf((props.id.startsWith('preset-') ? findPreset(props.id.slice(7)) : Store.trainings.get(props.id)) ?? {}) === 'run')

async function onClick(event: MouseEvent): Promise<void> {
  const link = event.currentTarget as HTMLAnchorElement
  const own = !props.id.startsWith('preset-')
  // Without a connection the server gives an error page that cannot be left in the installed app.
  if (!online.value) {
    event.preventDefault()
    showToast('Geen verbinding met de server')
    return
  }
  let record = own ? Store.trainings.get(props.id) : null
  if (record?.dirty) {
    event.preventDefault()
    await syncNow()
    record = Store.trainings.get(props.id)
    if (!record || record.dirty) {
      showToast('Synchroniseren mislukt, probeer het opnieuw')
      return
    }
    Store.markWatchSent(props.id, record.updatedAt)
    location.href = link.href
    return
  }
  Store.markWatchSent(props.id, record ? record.updatedAt : 1)
}
</script>

<template>
  <a
    v-if="isRun"
    :class="['btn', { small }]"
    :data-watch="id"
    :href="href"
    @click="onClick"
  ><AppIcon name="watch" /> Naar Watch{{ state }}</a>
</template>
