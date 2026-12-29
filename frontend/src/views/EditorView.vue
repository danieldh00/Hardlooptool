<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { scroller } from '@/scroller'
import { computed, nextTick, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'

import ChipTag from '@/components/ui/ChipTag.vue'
import HintText from '@/components/ui/HintText.vue'
import AppButton from '@/components/ui/AppButton.vue'
import StepRow from '@/components/StepRow.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { formatDay, isoDay, PLANNED_DAYS_KEPT, upcoming } from '@/domain/app-data'
import { isDuo } from '@/domain/duo'
import { addDays } from '@/domain/stats'
import { Store } from '@/domain/storage'
import * as Workout from '@/domain/workout'
import type { Item, Kind, Repeat, Step } from '@/domain/workout'
import EffortBars from '@/studio/EffortBars.vue'

/** Training editor (`#/edit/new` and `#/edit/<id>`): steps, repeat blocks, notes and planning. */
const route = useRoute()
const router = useRouter()

const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : 'new'))
const existing = id.value !== 'new' ? Store.trainings.get(id.value) : null

const blankStep = (kind: Kind = 'run', duration = 60): Step => ({ type: 'step', kind, duration })

interface Draft {
  name: string
  notes: string
  items: Item[]
  plannedDates: string[]
  fromPreset?: string | undefined
}

function startDraft(): Draft {
  if (existing) {
    return JSON.parse(
      JSON.stringify({ name: existing.name, notes: existing.notes ?? '', items: existing.items, plannedDates: upcoming(existing), fromPreset: existing.fromPreset }),
    ) as Draft
  }
  return { name: '', notes: '', plannedDates: [], items: [blankStep('warmup', 300), { type: 'repeat', times: 5, steps: [blankStep('run', 60), blankStep('walk', 90)] }, blankStep('cooldown', 300)] }
}

const missing = id.value !== 'new' && !existing
const draft = ref<Draft>(startDraft())
/** What is stored; different from the draft means there is something to lose. */
let stored = JSON.stringify(draft.value)
const planDate = ref('')
const today = isoDay()

const total = computed(() => Workout.totalDuration(draft.value))
const showWatch = useSetting('showWatch')

/** Keeps the scroll position when the list changes (the legacy editor redrew everything). */
async function keepScroll(change: () => void): Promise<void> {
  const el = scroller()
  const scroll = el.scrollTop
  change()
  await nextTick()
  el.scrollTop = scroll
}

function move(list: unknown[], index: number, direction: 'up' | 'down'): void {
  const other = direction === 'up' ? index - 1 : index + 1
  const a = list[index]
  const b = list[other]
  if (a === undefined || b === undefined) return
  list[index] = b
  list[other] = a
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function duplicate(list: unknown[], index: number): void {
  const item = list[index]
  if (item !== undefined) list.splice(index + 1, 0, clone(item))
}

function removeItem(index: number): void {
  draft.value.items.splice(index, 1)
}

function removeInner(blockIndex: number, stepIndex: number): void {
  const block = draft.value.items[blockIndex] as Repeat
  block.steps.splice(stepIndex, 1)
  // An empty repeat block makes no sense: remove the whole block.
  if (block.steps.length === 0) draft.value.items.splice(blockIndex, 1)
}

/** While typing only a usable number counts, so the field can be emptied first. */
function setTimes(block: Repeat, event: Event): void {
  const times = Number((event.target as HTMLInputElement).value)
  if (Number.isInteger(times) && times >= 1 && times <= 99) block.times = times
}

/** Done typing: the field shows what counts. */
function settleTimes(block: Repeat, event: Event): void {
  const field = event.target as HTMLInputElement
  block.times = Math.max(1, Math.min(99, Math.round(Number(field.value)) || block.times))
  field.value = String(block.times)
}

onBeforeRouteLeave(async () => {
  if (missing || JSON.stringify(draft.value) === stored) return true
  return ask({ title: 'Wijzigingen weggooien?', text: 'Deze training is nog niet opgeslagen.', yes: 'Weggooien', no: 'Verder bewerken', danger: true })
})

function addPlanDate(): void {
  if (!Workout.isDate(planDate.value)) {
    showToast('Kies eerst een dag')
    return
  }
  if (!draft.value.plannedDates.includes(planDate.value)) draft.value.plannedDates = [...draft.value.plannedDates, planDate.value].sort()
}

function removePlanDate(date: string): void {
  draft.value.plannedDates = draft.value.plannedDates.filter((planned) => planned !== date)
}

async function deleteTraining(): Promise<void> {
  if (!existing || !(await ask({ title: 'Training verwijderen?', text: `${draft.value.name} gaat ook uit je planning.`, yes: 'Verwijderen', danger: true }))) return
  Store.trainings.remove(existing.id)
  stored = JSON.stringify(draft.value)
  void syncNow()
  await router.push('/')
}

async function save(): Promise<void> {
  let clean: Workout.Training
  try {
    // The editor shows the days ahead. Recent past days stay for the week overview; older ones go, so the planning does not fill up (max. 60).
    const keepFrom = addDays(isoDay(), -PLANNED_DAYS_KEPT)
    const past = (existing?.plannedDates ?? []).filter((date) => date >= keepFrom && date < today)
    clean = Workout.sanitizeTraining({
      ...draft.value,
      plannedDates: [...past, ...draft.value.plannedDates.filter((date) => date >= today)],
      plannedTimes: existing?.plannedTimes,
      planId: existing?.planId,
      sport: existing?.sport,
    })
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Ongeldige training')
    return
  }
  Store.trainings.put({ ...clean, ...(existing ? { id: existing.id } : {}) })
  stored = JSON.stringify(draft.value)
  void syncNow()
  showToast('Opgeslagen')
  await router.push('/')
}
</script>

<template>
  <template v-if="missing">
    <p class="muted">
      Deze training bestaat niet (meer).
    </p>
    <AppButton
      to="/"
    >
      Terug
    </AppButton>
  </template>
  <form
    v-else
    class="editor"
    novalidate
    @submit.prevent="save"
  >
    <input
      v-model="draft.name"
      class="name"
      data-field="name"
      type="text"
      maxlength="80"
      placeholder="Naam van de training"
      required
    >
    <textarea
      v-model="draft.notes"
      data-field="notes"
      rows="2"
      maxlength="1000"
      placeholder="Notities (optioneel)"
    />
    <div class="editor-shape">
      <strong>{{ Workout.formatDuration(total) }}</strong>
      <EffortBars
        v-if="draft.items.length"
        :steps="Workout.flatten(draft)"
      />
    </div>
    <h2>Stappen</h2>
    <HintText v-if="isDuo(draft)">
      Laat de namen van de stappen staan. Lopen jullie samen, dan krijgt ieder vanzelf de eigen versie.
    </HintText>
    <div class="items">
      <template
        v-for="(item, index) in draft.items"
        :key="index"
      >
        <StepRow
          v-if="item.type !== 'repeat'"
          :step="item"
          :can-up="index > 0"
          :can-down="index < draft.items.length - 1"
          @move="(direction) => keepScroll(() => move(draft.items, index, direction))"
          @duplicate="keepScroll(() => duplicate(draft.items, index))"
          @remove="keepScroll(() => removeItem(index))"
        />
        <div
          v-else
          class="repeat"
        >
          <div class="repeat-head">
            <label>Herhaal <input
              data-field="times"
              type="number"
              inputmode="numeric"
              min="1"
              max="99"
              :value="item.times"
              @input="setTimes(item, $event)"
              @change="settleTimes(item, $event)"
            > ×</label>
            <div class="row-actions">
              <button
                type="button"
                data-act="up"
                :disabled="index === 0"
                aria-label="Blok omhoog"
                @click="keepScroll(() => move(draft.items, index, 'up'))"
              >
                <AppIcon
                  name="chevron"
                  class="up"
                />
              </button>
              <button
                type="button"
                data-act="down"
                :disabled="index >= draft.items.length - 1"
                aria-label="Blok omlaag"
                @click="keepScroll(() => move(draft.items, index, 'down'))"
              >
                <AppIcon
                  name="chevron"
                  class="down"
                />
              </button>
              <button
                type="button"
                data-act="dup"
                aria-label="Blok dupliceren"
                @click="keepScroll(() => duplicate(draft.items, index))"
              >
                <AppIcon name="copy" />
              </button>
              <button
                type="button"
                data-act="del"
                aria-label="Blok verwijderen"
                @click="keepScroll(() => removeItem(index))"
              >
                <AppIcon name="trash" />
              </button>
            </div>
          </div>
          <StepRow
            v-for="(inner, innerIndex) in item.steps"
            :key="innerIndex"
            :step="inner"
            :can-up="innerIndex > 0"
            :can-down="innerIndex < item.steps.length - 1"
            @move="(direction) => keepScroll(() => move(item.steps, innerIndex, direction))"
            @duplicate="keepScroll(() => duplicate(item.steps, innerIndex))"
            @remove="keepScroll(() => removeInner(index, innerIndex))"
          />
          <AppButton
            variant="ghost" size="small"
            type="button"
            data-act="add-inner"
            @click="keepScroll(() => item.steps.push(blankStep('walk', 60)))"
          >
            Stap in dit blok
          </AppButton>
        </div>
      </template>
    </div>
    <div class="add-row">
      <AppButton
        data-act="add-step"
        type="button"
        @click="keepScroll(() => draft.items.push(blankStep()))"
      >
        Stap erbij
      </AppButton>
      <AppButton
        data-act="add-repeat"
        type="button"
        @click="keepScroll(() => draft.items.push({ type: 'repeat', times: 4, steps: [blankStep('run', 60), blankStep('walk', 60)] }))"
      >
        Herhaalblok erbij
      </AppButton>
    </div>
    <HintText>
      Een stap duurt de ingestelde tijd; de afstand is een richtlijn.<template v-if="showWatch">
        Op de Apple Watch telt de afstand.
      </template>
    </HintText>
    <div class="planning">
      <h2>Inplannen</h2>
      <div class="chips">
        <template v-if="draft.plannedDates.length">
          <ChipTag
            v-for="date in draft.plannedDates"
            :key="date"
           
          >{{ formatDay(date) }}<button
            class="icon"
            data-act="unplan"
            type="button"
            aria-label="Dag verwijderen"
            @click="removePlanDate(date)"
          ><AppIcon name="close" /></button></ChipTag>
        </template>
        <span
          v-else
          class="muted small"
        >Nog niet ingepland.</span>
      </div>
      <div class="plan-add">
        <input
          v-model="planDate"
          data-plan-date
          type="date"
          :min="today"
          aria-label="Dag"
        >
        <AppButton
          size="small"
          data-act="plan"
          type="button"
          @click="addPlanDate"
        >
          Toevoegen
        </AppButton>
      </div>
    </div>
    <div class="save-row">
      <AppButton
        variant="primary"
        type="submit"
      >
        Opslaan
      </AppButton>
      <AppButton
        to="/"
      >
        Annuleren
      </AppButton>
      <AppButton
v-if="existing"
        variant="danger"
        data-act="delete-training"
        type="button"
        @click="deleteTraining"
      >
        Verwijderen
      </AppButton>
    </div>
  </form>
</template>
