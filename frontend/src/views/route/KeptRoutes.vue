<script setup lang="ts">
import { onMounted, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { ask } from '@/composables/useAsk'
import type { KeptRoute } from '@/domain/kept-routes'
import { forget, keepOnDevice, keeping, kept, loadKept } from '@/views/route/kept'
import KeptMap from '@/views/route/KeptMap.vue'

/** The routes saved on this device. One opens at a time, with its map and your place on it. */
const open = ref('')
const km = (meters: number): string => (meters / 1000).toFixed(1).replace('.', ',')
const when = (time: number): string => new Date(time).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' })

onMounted(() => void loadKept())

async function remove(item: KeptRoute): Promise<void> {
  if (await ask({ title: `${item.name} verwijderen?`, text: 'De route en de kaart gaan van dit toestel af.', yes: 'Verwijderen', danger: true })) await forget(item.id)
}
</script>

<template>
  <section
    v-if="kept.length"
    class="kept-routes"
  >
    <SubHeading>Bewaarde routes</SubHeading>
    <ul>
      <li
        v-for="item in kept"
        :key="item.id"
      >
        <button
          type="button"
          class="kept-row"
          :aria-expanded="open === item.id"
          @click="open = open === item.id ? '' : item.id"
        >
          <span>{{ item.name }}<small>{{ when(item.savedAt) }}{{ item.whole || keeping.id === item.id ? '' : ', kaart niet compleet' }}</small></span>
          <b>{{ km(item.route.stats.distance) }}<small>km</small></b>
        </button>
        <template v-if="open === item.id">
          <KeptMap
            :route="item.route"
            :kept-as="item.id"
          />
          <div class="kept-actions">
            <AppButton
              v-if="!item.whole"
              size="small"
              :disabled="keeping.id !== ''"
              @click="keepOnDevice(item.id, item.name, item.route)"
            >
              Kaart opnieuw ophalen
            </AppButton>
            <AppButton
              size="small"
              @click="remove(item)"
            >
              Verwijderen
            </AppButton>
          </div>
        </template>
      </li>
    </ul>
  </section>
</template>
