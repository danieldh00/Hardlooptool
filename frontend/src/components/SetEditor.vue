<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'

import { SPORT_SESSIONS } from '@/domain/sport-sessions'
import { Store } from '@/domain/storage'
import { lastSet } from '@/domain/strength'
import type { StrengthSet } from '@/domain/types'
import { flatten } from '@/domain/workout'

/** Sets per exercise, to fill in or correct after a strength training. Rows without repetitions are left out. */
const model = defineModel<StrengthSet[]>({ required: true })

interface Row {
  reps: string
  kg: string
}
interface Group {
  exercise: string
  rows: Row[]
}
const kgText = (kg: number | null): string => (kg === null ? '' : String(kg).replace('.', ','))
const groups = ref<Group[]>([])
for (const set of model.value) {
  const row = { reps: String(set.reps), kg: kgText(set.kg) }
  const group = groups.value.find((item) => item.exercise === set.exercise)
  if (group) group.rows.push(row)
  else groups.value.push({ exercise: set.exercise, rows: [row] })
}

const listId = useId()
const known = computed(() => [
  ...new Set([
    ...Store.history.all().flatMap((record) => (record.sets ?? []).map((set) => set.exercise)),
    ...SPORT_SESSIONS.filter((session) => session.sport === 'strength').flatMap((session) => flatten(session).filter((step) => step.kind === 'drill').map((step) => step.label)),
  ]),
])

function parse(row: Row): { reps: number; kg: number | null } | null {
  const reps = Number(row.reps)
  const kg = Number(row.kg.trim().replace(',', '.'))
  if (!Number.isInteger(reps) || reps < 1 || reps > 1000) return null
  return { reps, kg: Number.isFinite(kg) && kg > 0 && kg <= 1000 ? Math.round(kg * 100) / 100 : null }
}
watch(
  groups,
  (now) => {
    model.value = now.flatMap((group) => {
      const exercise = group.exercise.trim().slice(0, 60)
      return exercise ? group.rows.flatMap((row) => { const set = parse(row); return set ? [{ exercise, ...set }] : [] }) : []
    })
  },
  { deep: true },
)

function addRow(group: Group): void {
  const last = group.rows[group.rows.length - 1]
  group.rows.push(last ? { ...last } : { reps: '', kg: '' })
}
function removeRow(group: Group, index: number): void {
  group.rows.splice(index, 1)
  if (group.rows.length === 0) groups.value.splice(groups.value.indexOf(group), 1)
}
/** A known exercise starts with what you did last time. */
function fill(group: Group): void {
  const row = group.rows[0]
  const before = group.rows.length === 1 && row && !row.reps && !row.kg ? lastSet(Store.history.all(), group.exercise) : null
  if (row && before) Object.assign(row, { reps: String(before.reps), kg: kgText(before.kg) })
}
</script>

<template>
  <fieldset class="set-editor">
    <legend>Sets</legend>
    <datalist :id="listId">
      <option
        v-for="name in known"
        :key="name"
        :value="name"
      />
    </datalist>
    <div
      v-for="(group, g) in groups"
      :key="g"
      class="set-group"
    >
      <input
        v-model="group.exercise"
        type="text"
        maxlength="60"
        aria-label="Oefening"
        placeholder="Oefening"
        :list="listId"
        @change="fill(group)"
      >
      <div
        v-for="(row, index) in group.rows"
        :key="index"
        class="set-row"
      >
        <span>{{ index + 1 }}</span>
        <label><input
          v-model="row.reps"
          type="text"
          inputmode="numeric"
          :aria-label="`${group.exercise || 'Oefening'}, set ${index + 1}: herhalingen`"
        > keer</label>
        <label><input
          v-model="row.kg"
          type="text"
          inputmode="decimal"
          :aria-label="`${group.exercise || 'Oefening'}, set ${index + 1}: kilo`"
        > kg</label>
        <button
          type="button"
          class="icon"
          :aria-label="`Set ${index + 1} van ${group.exercise || 'oefening'} verwijderen`"
          @click="removeRow(group, index)"
        >
          ✕
        </button>
      </div>
      <button
        type="button"
        class="set-add"
        @click="addRow(group)"
      >
        + Set
      </button>
    </div>
    <button
      type="button"
      class="set-add"
      @click="groups.push({ exercise: '', rows: [{ reps: '', kg: '' }] })"
    >
      + Oefening
    </button>
  </fieldset>
</template>
