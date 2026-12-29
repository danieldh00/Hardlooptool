<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import ListRow from '@/components/ui/ListRow.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import HintText from '@/components/ui/HintText.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { fetchAgendaWeek, type AgendaWeek } from '@/api/agenda'
import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import { currentDay } from '@/composables/useDay'
import { formatDay, planningWeekStart, planTraining, refOf, suggestionQueue, unplanTraining, visiblePrograms } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { Store, storeVersion, track } from '@/domain/storage'
import * as Workout from '@/domain/workout'
import { session } from '@/session'

/** "Week": tick the days to run, pick a training and time per day, save to the planning. */
const route = useRoute()
const router = useRouter()
const today = currentDay

const start = computed(() => {
  const param = typeof route.query.start === 'string' ? route.query.start : ''
  return Workout.isDate(param) ? Stats.weekStart(param) : planningWeekStart(today.value)
})
const days = computed(() => [0, 1, 2, 3, 4, 5, 6].map((offset) => Stats.addDays(start.value, offset)))

interface DayState {
  checked: boolean
  ref: string
  time: string
  had: string
  /** The choice as loaded, to tell whether it was changed here. */
  loaded: string
}
const choice = (state: Omit<DayState, 'loaded'>): string => JSON.stringify([state.checked, state.ref, state.time])
const states = reactive<Record<string, DayState>>({})
const queue = ref<string[]>([])
const agenda = ref<AgendaWeek | null>(null)
const agendaNote = ref('')
const unlinked = ref(false)

const plannedOn = (day: string) => Store.trainings.all().filter((training) => (training.plannedDates ?? []).includes(day))

/** Fills the form from the stored planning (on load and when the week changes). Choices not saved yet stay, also those of another week. */
function load(): void {
  const defaultTime = Store.settings().runTime || '19:00'
  queue.value = suggestionQueue()
  for (const [day, state] of Object.entries(states)) if (choice(state) === state.loaded) Reflect.deleteProperty(states, day)
  for (const day of days.value) {
    if (states[day]) continue
    const first = plannedOn(day)[0]
    const state = { checked: Boolean(first), ref: first ? refOf(first) : '', time: first ? (first.plannedTimes?.[day] ?? '') : defaultTime, had: first?.id ?? '' }
    states[day] = { ...state, loaded: choice(state) }
  }
}

/** Suggestions slide on: a ticked day takes the next programme training that is not yet chosen on another day. */
function refreshSuggestions(): void {
  const taken = new Set<string>()
  for (const state of Object.values(states)) if (state.checked && state.ref) taken.add(state.ref)
  for (const day of days.value) {
    const state = states[day]
    if (state?.checked && !state.ref) {
      const next = queue.value.find((candidate) => !taken.has(candidate))
      if (next) {
        state.ref = next
        taken.add(next)
      }
    }
  }
}

function toggle(day: string): void {
  const state = states[day]
  if (!state) return
  if (!state.checked) state.ref = ''
  refreshSuggestions()
}

function submit(): void {
  let changed = 0
  let lastTime: string | null = null
  for (const day of Object.keys(states).sort()) {
    if (day < today.value) continue
    const state = states[day]
    if (!state) continue
    const had = state.had ? Store.trainings.get(state.had) : null
    const same = Boolean(had && state.checked && state.ref === refOf(had))
    if (had && !same) {
      unplanTraining(had.id, day)
      changed++
    }
    if (state.checked && state.ref) {
      if (same && had && (had.plannedTimes?.[day] ?? '') === state.time) continue
      planTraining(same && had ? had.id : state.ref, day, state.time)
      if (state.time) lastTime = state.time
      changed++
    }
  }
  if (lastTime) Store.saveSettings({ runTime: lastTime })
  if (!changed) {
    showToast('Niets gewijzigd')
    return
  }
  void syncNow()
  showToast('Week ingepland')
  void router.push('/plan')
}

/** Appointments from the shared calendar for the days (when linked). */
async function showAgenda(): Promise<void> {
  agenda.value = null
  agendaNote.value = ''
  unlinked.value = false
  if (!session.user || !isOnline()) return
  try {
    agenda.value = await fetchAgendaWeek(start.value)
  } catch {
    agendaNote.value = 'De gezamenlijke agenda is nu niet bereikbaar.'
    return
  }
  if (!agenda.value.configured) unlinked.value = true
}

function agendaItems(day: string): AgendaWeek['events'] {
  return (agenda.value?.events ?? []).filter((event) => !event.ours && event.day <= day && (event.allDay ? (event.endDay ?? '') > day : event.day === day))
}

const own = computed(() => {
  track()
  return Store.trainings.all().filter((training) => !training.planId || (training.plannedDates ?? []).length).sort((a, b) => a.name.localeCompare(b.name, 'nl')).filter((training) => !training.fromPreset)
})

/** Something was changed by hand; from then on the form is left alone. */
const touched = ref(false)

watch(start, () => {
  touched.value = false
  load()
  void showAgenda()
})
// The planning can arrive after the screen opened (a link from a message, before the first sync).
watch(storeVersion, () => {
  if (!touched.value) load()
})
load()
onMounted(() => void showAgenda())
</script>

<template>
  <section>
    <PageHeader :title="`Week ${String(Stats.isoWeek(start))}`">
      <div class="step-nav">
        <AppButton
          size="small"
          :to="`/week?start=${Stats.addDays(start, -7)}`"
          aria-label="Vorige week"
        >
          <AppIcon name="chevron" class="back" />
        </AppButton>
        <AppButton
          size="small"
          :to="`/week?start=${Stats.addDays(start, 7)}`"
          aria-label="Volgende week"
        >
          <AppIcon name="chevron" />
        </AppButton>
      </div>
    </PageHeader>
    <HintText>
      {{ formatDay(start) }} t/m {{ formatDay(days[6] ?? start) }}. Zet de dagen aan waarop je traint.
    </HintText>
    <form
      class="week-form"
      @input="touched = true"
      @change="touched = true"
      @submit.prevent="submit"
    >
      <ul class="week-days">
        <template
          v-for="day in days"
          :key="day"
        >
          <li
            v-if="states[day]"
            :class="['week-day', { past: day < today, on: states[day].checked }]"
          >
            <ListRow
        v-model="states[day].checked"
              type="checkbox"
              :name="`run-${day}`"
              :disabled="day < today"
              @change="toggle(day)"
            >
              <strong>{{ day === today ? 'Vandaag' : formatDay(day) }}</strong><small v-if="plannedOn(day).length > 1">Ook gepland: {{ plannedOn(day).slice(1).map((training) => training.name).join(', ') }}</small>
            </ListRow>
            <div class="week-agenda small muted">
              <template v-if="agenda?.configured">
                <template v-if="agendaItems(day).length">
                  <div
                    v-for="(event, index) in agendaItems(day)"
                    :key="index"
                    :class="{ free: event.free }"
                  >
                    {{ event.allDay ? 'Hele dag' : `${event.start ?? ''}–${event.end ?? ''}` }}, {{ event.subject }}
                  </div>
                </template>
                <div v-else>
                  Geen afspraken
                </div>
              </template>
            </div>
            <div
              class="week-pick"
              :hidden="!states[day].checked"
            >
              <select
                v-model="states[day].ref"
                :name="`training-${day}`"
                :aria-label="`Training op ${formatDay(day)}`"
                :disabled="day < today"
              >
                <option value="">
                  Kies een training…
                </option>
                <optgroup
                  v-if="own.length"
                  label="Mijn trainingen"
                >
                  <option
                    v-for="training in own"
                    :key="training.id"
                    :value="training.id"
                  >
                    {{ training.name }}
                  </option>
                </optgroup>
                <optgroup
                  v-for="program in visiblePrograms(states[day].ref)"
                  :key="program.id"
                  :label="`Schema: ${program.name}`"
                >
                  <option
                    v-for="item in program.trainings"
                    :key="item.presetId"
                    :value="`preset:${item.presetId}`"
                  >
                    {{ item.name }}
                  </option>
                </optgroup>
                <optgroup label="Voorbeelden">
                  <option
                    v-for="item in Workout.PRESETS"
                    :key="item.presetId"
                    :value="`preset:${item.presetId}`"
                  >
                    {{ item.name }}
                  </option>
                </optgroup>
              </select>
              <input
                v-model="states[day].time"
                type="time"
                :name="`time-${day}`"
                aria-label="Tijd"
                :disabled="day < today"
              >
            </div>
          </li>
        </template>
      </ul>
      <AppButton
        variant="primary"
        type="submit"
      >
        Opslaan
      </AppButton>
    </form>
    <div class="agenda-note muted small">
      <template v-if="agendaNote">
        {{ agendaNote }}
      </template>
      <template v-else-if="unlinked">
        Koppel bij <RouterLink to="/settings">
          Instellingen
        </RouterLink> de gezamenlijke agenda om hier jullie afspraken te zien.
      </template>
    </div>
  </section>
</template>
