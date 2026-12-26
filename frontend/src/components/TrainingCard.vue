<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import { syncNow } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { minutesText } from '@/composables/useWeek'
import { copyPreset, currentVdot, describeTraining, formatDay, presetTrainingId, upcoming } from '@/domain/app-data'
import { canHaveRoute } from '@/domain/session-route'
import * as Workout from '@/domain/workout'
import type { Preset, TrainingRecord } from '@/domain/workout'
import EffortBars from '@/studio/EffortBars.vue'

import WatchLink from './WatchLink.vue'

/** An own training or a preset ("Voorbeelden"): the shape of the training and one start button; the rest is in the menu. */
const props = defineProps<{ training: TrainingRecord | Preset; preset?: boolean }>()

const router = useRouter()
const showWatch = useSetting('showWatch')
const menu = ref(false)

const presetId = computed(() => ('presetId' in props.training ? props.training.presetId : ''))
const own = computed(() => props.training as TrainingRecord)
const id = computed(() => (props.preset ? `preset:${presetId.value}` : own.value.id))
const planned = computed(() => upcoming(props.training as TrainingRecord))
const line = computed(() => (planned.value[0] ? `Gepland op ${planned.value.map(formatDay).join(', ')}` : minutesText(Workout.totalDuration(props.training) / 60)))

const hasRoute = computed(() => canHaveRoute(props.training, currentVdot()))

/** Copies a preset to an own, editable training. */
async function copy(): Promise<void> {
  const id = copyPreset(presetId.value)
  if (id === null) return
  void syncNow()
  await router.push(`/edit/${id}`)
}
</script>

<template>
  <article class="session">
    <h3>{{ training.name }}</h3>
    <p>{{ line }}</p>
    <EffortBars :steps="Workout.flatten(training)" />
    <div class="session-actions">
      <button
        type="button"
        class="round"
        :aria-label="`Meer over ${training.name}`"
        @click="menu = true"
      >
        <AppIcon
          name="more"
          class="dots"
        />
      </button>
      <RouterLink
        class="round go"
        :to="`/run/${encodeURIComponent(id)}`"
        :aria-label="`Start ${training.name}`"
      >
        <AppIcon name="play" />
      </RouterLink>
    </div>
    <SheetPanel
      :open="menu"
      :title="training.name"
      @close="menu = false"
    >
      <p class="session-about">
        {{ describeTraining(training) }}
      </p>
      <p
        v-if="training.notes"
        class="session-about muted"
      >
        {{ training.notes }}
      </p>
      <div class="sheet-menu">
        <AppButton
          variant="primary"
          :to="`/run/${encodeURIComponent(id)}`"
        >
          <AppIcon name="play" /> Start
        </AppButton>
        <AppButton
          v-if="hasRoute"
          :to="`/route?training=${encodeURIComponent(id)}`"
        >
          <AppIcon name="pin" /> Route maken
        </AppButton>
        <WatchLink
          v-if="showWatch"
          :id="preset ? presetTrainingId(presetId) : own.id"
        />
        <AppButton
          v-if="preset"
          @click="copy"
        >
          <AppIcon name="edit" /> Kopiëren en aanpassen
        </AppButton>
        <AppButton
          v-else
          :to="`/edit/${own.id}`"
        >
          <AppIcon name="edit" /> Bewerken
        </AppButton>
      </div>
    </SheetPanel>
  </article>
</template>
