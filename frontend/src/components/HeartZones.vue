<script setup lang="ts">
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { profile, saveProfile } from '@/domain/app-data'
import { HR_ZONE_NAMES, hrEdges, validEdges } from '@/domain/effort'
import { track } from '@/domain/storage'

/** The heart-rate zones: calculated from maximum and resting heart rate, or set by hand. */
const edges = computed(() => {
  track()
  return hrEdges(profile())
})
const own = computed(() => {
  track()
  return Boolean(profile().hrZones)
})
const range = (zone: number): string => {
  const list = edges.value ?? []
  if (zone === 0) return `tot ${String(list[0])}`
  if (zone === 4) return `vanaf ${String((list[3] ?? 0) + 1)}`
  return `${String((list[zone - 1] ?? 0) + 1)}–${String(list[zone])}`
}

const open = ref(false)
const form = ref<string[]>(['', '', '', ''])
const error = ref<{ zone: number; text: string } | null>(null)
function edit(): void {
  error.value = null
  form.value = (edges.value ?? ['', '', '', '']).map(String)
  open.value = true
}
function store(hrZones: number[] | null, text: string): void {
  saveProfile({ hrZones })
  void syncNow()
  showToast(text)
  open.value = false
}
function save(): void {
  const values = form.value.map(Number)
  if (!validEdges(values)) {
    const wrong = values.findIndex((value, index) => !(value >= 60 && value <= 230 && value > (values[index - 1] ?? 0)))
    error.value = { zone: Math.max(wrong, 0) + 1, text: 'Elke zone moet hoger eindigen dan de vorige, tussen 60 en 230' }
    return
  }
  store(values, 'Opgeslagen')
}
</script>

<template>
  <section>
    <h2>Hartslagzones</h2>
    <ol
      v-if="edges"
      class="hr-zones"
    >
      <li
        v-for="(name, zone) in HR_ZONE_NAMES"
        :key="name"
        :style="{ width: `${String(60 + zone * 10)}%` }"
      >
        <span>Zone {{ zone + 1 }}, {{ name.toLowerCase() }}</span><b>{{ range(zone) }}</b>
      </li>
    </ol>
    <HintText>{{ own ? 'Zelf ingesteld.' : edges ? 'Berekend uit je maximale hartslag en rusthartslag.' : 'Vul bij je niveau je maximale hartslag in, of stel de zones zelf in.' }}</HintText>
    <AppButton @click="edit">
      Zones aanpassen
    </AppButton>
    <SheetPanel
      :open="open"
      title="Hartslagzones"
      @close="open = false"
    >
      <form @submit.prevent="save">
        <HintText>Tot en met welke hartslag loopt elke zone? Alles daarboven is zone 5.</HintText>
        <FormField
          v-for="zone in 4"
          :key="zone"
          v-model="form[zone - 1]!"
          :label="`Zone ${String(zone)}, ${(HR_ZONE_NAMES[zone - 1] ?? '').toLowerCase()}`"
          :name="`zone${String(zone)}`"
          type="number"
          inputmode="numeric"
          min="60"
          max="230"
          required
          :error="error?.zone === zone ? error.text : ''"
        />
        <div class="actions">
          <AppButton
            variant="primary"
            type="submit"
          >
            Opslaan
          </AppButton>
          <AppButton
            v-if="own"
            @click="store(null, 'Zones worden weer berekend')"
          >
            Weer berekenen
          </AppButton>
        </div>
      </form>
    </SheetPanel>
  </section>
</template>
