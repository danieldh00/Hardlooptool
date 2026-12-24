<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, ref, watch } from 'vue'

import { formatDistance, KINDS, TARGETS } from '@/domain/workout'
import type { Kind, Step, TargetKey } from '@/domain/workout'

/**
 * One step in the training editor. The minute, second and distance fields keep their own text while
 * typing (like the legacy editor, which redrew only on `change`), so the cursor never jumps.
 */
const props = defineProps<{ step: Step; canUp: boolean; canDown: boolean; inRepeat?: boolean }>()
// The editor owns this draft object and edits it in place, as the legacy editor did.
const model = (): Step => props.step
const emit = defineEmits<{ move: [direction: 'up' | 'down']; duplicate: []; remove: [] }>()

const split = (): { minutes: string; seconds: string } => ({ minutes: String(Math.floor(model().duration / 60)), seconds: String(model().duration % 60) })
const minutes = ref(split().minutes)
const seconds = ref(split().seconds)
const distance = ref(model().distance ? String(model().distance) : '')

/** Duration the current texts stand for (minutes ≥ 0, seconds 0-59). */
function typedDuration(): number {
  return Math.max(0, Number(minutes.value) || 0) * 60 + Math.max(0, Math.min(59, Number(seconds.value) || 0))
}

function typedDistance(): number {
  return Math.round(Number(distance.value) || 0)
}

// The step changed from outside (moved, duplicated): show its values.
watch(
  () => [model().duration, model().distance] as const,
  ([duration, meters]) => {
    if (duration !== typedDuration()) {
      minutes.value = String(Math.floor(duration / 60))
      seconds.value = String(duration % 60)
    }
    if ((meters ?? 0) !== typedDistance()) distance.value = meters ? String(meters) : ''
  },
)

function writeDuration(): void {
  model().duration = typedDuration()
}

function writeDistance(): void {
  const meters = typedDistance()
  if (meters > 0) model().distance = meters
  else delete model().distance
}

function settle(): void {
  writeDuration()
  writeDistance()
  minutes.value = String(Math.floor(model().duration / 60))
  seconds.value = String(model().duration % 60)
}

function setTarget(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (value) model().target = value as TargetKey
  else delete model().target
}

function setLabel(event: Event): void {
  const value = (event.target as HTMLInputElement).value.trim()
  if (value) model().label = value
  else delete model().label
}

function setKind(event: Event): void {
  model().kind = (event.target as HTMLSelectElement).value as Kind
}
/** What is set behind the fold, or what can be set there. */
const extras = computed(() => {
  const set = [props.step.target ? TARGETS[props.step.target].label : '', props.step.distance ? formatDistance(props.step.distance) : '', props.step.label ?? ''].filter(Boolean)
  return set.length ? set.join(', ') : 'Tempo, afstand, omschrijving'
})
</script>

<template>
  <div
    class="step"
  >
    <div class="step-main">
      <select
        data-field="kind"
        aria-label="Soort"
        @change="setKind"
      >
        <option
          v-for="(info, key) in KINDS"
          :key="key"
          :value="key"
          :selected="key === step.kind"
        >
          {{ info.label }}
        </option>
      </select>
      <div class="duration">
        <input
          v-model="minutes"
          data-field="min"
          type="number"
          inputmode="numeric"
          min="0"
          max="240"
          aria-label="Minuten"
          @input="writeDuration"
          @change="settle"
        ><span>min</span>
        <input
          v-model="seconds"
          data-field="sec"
          type="number"
          inputmode="numeric"
          min="0"
          max="59"
          aria-label="Seconden"
          @input="writeDuration"
          @change="settle"
        ><span>s</span>
      </div>
    </div>
    <details class="more">
      <summary>{{ extras }}</summary>
    <label class="step-watch">Tempo
      <select
        data-field="target"
        aria-label="Doeltempo"
        @change="setTarget"
      >
        <option value="">geen</option>
        <option
          v-for="(info, key) in TARGETS"
          :key="key"
          :value="key"
          :selected="key === step.target"
        >
          {{ info.label }}
        </option>
      </select>
    </label>
    <label class="step-watch">Afstand
      <input
        v-model="distance"
        data-field="dist"
        type="number"
        inputmode="numeric"
        min="0"
        max="100000"
        step="10"
        placeholder="op tijd"
        aria-label="Afstand in meters"
        @input="writeDistance"
        @change="settle"
      ><span>m</span>
    </label>
    <div class="step-extra">
      <input
        data-field="label"
        type="text"
        maxlength="40"
        placeholder="Eigen omschrijving (optioneel)"
        :value="step.label ?? ''"
        @change="setLabel"
      >
    </div>
    </details>
    <div class="row-actions">
        <button
          type="button"
          data-act="up"
          :disabled="!canUp"
          aria-label="Omhoog"
          @click="emit('move', 'up')"
        >
          <AppIcon
            name="chevron"
            class="up"
          />
        </button>
        <button
          type="button"
          data-act="down"
          :disabled="!canDown"
          aria-label="Omlaag"
          @click="emit('move', 'down')"
        >
          <AppIcon
            name="chevron"
            class="down"
          />
        </button>
        <button
          type="button"
          data-act="dup"
          aria-label="Dupliceren"
          @click="emit('duplicate')"
        >
          <AppIcon name="copy" />
        </button>
        <button
          type="button"
          data-act="del"
          aria-label="Verwijderen"
          @click="emit('remove')"
        >
          <AppIcon name="trash" />
        </button>
    </div>
  </div>
</template>
