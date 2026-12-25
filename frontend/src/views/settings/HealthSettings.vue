<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { ref } from 'vue'

import { importActivities } from '@/api/activities'
import { messageOf } from '@/api/errors'
import HintText from '@/components/ui/HintText.vue'
import { syncNow } from '@/composables/useAppState'
import { importExport } from '@/domain/health'
import { session } from '@/session'

/** Settings > "Apple Health import": reads export.zip in the browser, sends only a summary per run. */
const status = ref('')

async function pick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  // The same file can be picked again after an error.
  input.value = ''
  if (typeof DecompressionStream === 'undefined') {
    status.value = 'Deze browser kan het zipbestand niet uitpakken (iOS 16.4 of nieuwer nodig).'
    return
  }
  status.value = 'Lezen… 0%'
  let runs
  try {
    runs = await importExport(file, {
      onProgress: (fraction) => {
        status.value = `Lezen… ${String(Math.round(fraction * 100))}%`
      },
    })
  } catch (error) {
    status.value = `Lezen mislukt: ${error instanceof Error ? error.message : String(error)}`
    return
  }
  if (!runs.length) {
    status.value = 'Geen hardloopworkouts gevonden in deze export.'
    return
  }
  let imported = 0
  let skipped = 0
  try {
    for (let i = 0; i < runs.length; i += 1000) {
      status.value = `Versturen… ${String(i)} van ${String(runs.length)}`
      const result = await importActivities(runs.slice(i, i + 1000))
      imported += result.imported
      skipped += result.skipped
    }
  } catch (error) {
    status.value = `Versturen mislukt: ${messageOf(error, 'onbekende fout')}`
    return
  }
  await syncNow()
  status.value = `${String(imported)} loopje(s) geïmporteerd${skipped ? `, ${String(skipped)} overgeslagen (al bekend)` : ''}.`
}
</script>

<template>
  <HintText>
    Oude loopjes ophalen uit je Gezondheid-export (afstand, tijd, hartslag): in de Gezondheid-app op je iPhone → je profielfoto → <em>Exporteer alle gezondheidsgegevens</em>, en kies hier het bestand <code>export.zip</code>. Het bestand wordt op dit toestel gelezen; alleen de samenvatting per loopje gaat naar de server. Loopjes die al uit Strava komen worden overgeslagen.
  </HintText>
  <HintText v-if="!session.user">
    Log in om te importeren.
  </HintText>
  <template v-else>
    <label class="btn health-pick"><AppIcon name="upload" /> export.zip kiezen<input
      type="file"
      name="health"
      accept=".zip,.xml,application/zip,text/xml"
      hidden
      @change="pick"
    ></label>
    <p
      class="muted small health-status"
      aria-live="polite"
    >
      {{ status }}
    </p>
  </template>
</template>
