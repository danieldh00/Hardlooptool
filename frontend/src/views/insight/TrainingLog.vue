<script setup lang="ts">
import { computed, ref } from 'vue'

import SportFilter from '@/components/SportFilter.vue'
import AppButton from '@/components/ui/AppButton.vue'
import { currentDay } from '@/composables/useDay'
import { allSessions, sportsDone } from '@/composables/useSessions'
import { minutesText } from '@/composables/useWeek'
import { logWeeks } from '@/domain/insight'
import type { LoggedSession } from '@/domain/sessions'
import { SPORT_COLORS, SPORT_NAMES, type SportKind } from '@/domain/sport'

/** Every week as a row of days: a circle per day, as big as the time that was trained. */
const STEP = 26
const sport = ref<SportKind | null>(null)
const shown = ref(STEP)

const weeks = computed(() => logWeeks(sport.value ? allSessions.value.filter((session) => session.sport === sport.value) : allSessions.value, currentDay.value))
/** The rows per month; a week belongs to the month of its Sunday. */
const months = computed(() => {
  const list: { name: string; weeks: typeof weeks.value }[] = []
  for (const week of weeks.value.slice(0, shown.value)) {
    const name = new Date(`${week.days[6]?.day ?? week.start}T12:00:00`).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
    const last = list[list.length - 1]
    if (last?.name === name) last.weeks.push(week)
    else list.push({ name, weeks: [week] })
  }
  return list
})
const LABELS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
const whole = (value: number): string => Math.round(value).toLocaleString('nl-NL')

const minutesOf = (items: LoggedSession[]): number => items.reduce((sum, item) => sum + item.minutes, 0)
/** The area follows the time; two hours or more is a full circle. */
const size = (items: LoggedSession[]): number => Math.round(12 + 28 * Math.sqrt(Math.min(1, minutesOf(items) / 120)))
/** The longest training of the day gives the colour and is the one that opens. */
const main = (items: LoggedSession[]): LoggedSession | undefined => [...items].sort((a, b) => b.minutes - a.minutes)[0]
const number = (items: LoggedSession[]): string => {
  const km = items.reduce((sum, item) => sum + item.km, 0)
  return km >= 1 ? whole(km) : whole(minutesOf(items))
}
const describe = (day: string, items: LoggedSession[]): string =>
  `${new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}: ${items.map((item) => `${SPORT_NAMES[item.sport]}, ${minutesText(item.minutes)}${item.km >= 1 ? `, ${whole(item.km)} km` : ''}`).join('; ')}`
</script>

<template>
  <div class="training-log">
    <SportFilter
      v-model="sport"
      :sports="sportsDone"
      all
    />
    <p
      v-if="allSessions.length === 0"
      class="muted"
    >
      Nog geen trainingen.
    </p>
    <template v-else>
      <p class="muted small">
        Hoe groter de cirkel, hoe langer je bezig was. Het getal is de afstand in km, of de tijd in minuten zonder afstand.
      </p>
      <div
        class="log-row log-head"
        aria-hidden="true"
      >
        <span
          v-for="label in LABELS"
          :key="label"
        >{{ label }}</span>
      </div>
      <section
        v-for="month in months"
        :key="month.name"
      >
        <h2 class="month-name">
          {{ month.name }}
        </h2>
        <div
          v-for="week in month.weeks"
          :key="week.start"
          class="log-row"
        >
          <div
            v-for="day in week.days"
            :key="day.day"
            class="log-day"
          >
            <RouterLink
              v-if="day.items.length > 0"
              :to="`/analyse/${encodeURIComponent(main(day.items)?.id ?? '')}`"
              :aria-label="describe(day.day, day.items)"
            >
              <i :style="{ width: `${size(day.items)}px`, height: `${size(day.items)}px`, background: SPORT_COLORS[main(day.items)?.sport ?? 'other'] }">
                <b v-if="size(day.items) >= 24">{{ number(day.items) }}</b>
              </i>
            </RouterLink>
            <span
              v-else
              :class="{ today: day.day === currentDay }"
              aria-hidden="true"
            >{{ day.day > currentDay ? '' : Number(day.day.slice(8)) }}</span>
          </div>
          <p>
            <template v-if="week.count > 0">
              <strong>{{ minutesText(week.minutes) }}</strong><span v-if="week.km >= 1">{{ whole(week.km) }} km</span>
            </template>
          </p>
        </div>
      </section>
      <AppButton
        v-if="weeks.length > shown"
        class="log-older"
        @click="shown += STEP"
      >
        Eerdere weken
      </AppButton>
    </template>
  </div>
</template>

<style scoped>
.month-name { margin: 24px 0 4px; }
.log-row { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)) 72px; align-items: center; min-height: 48px; border-bottom: 1px solid var(--line); }
.log-head { min-height: 0; padding-bottom: 6px; color: var(--muted); font-size: .88rem; text-align: center; }
.log-day { display: grid; place-items: center; }
.log-day a { display: grid; place-items: center; width: 100%; height: 46px; color: var(--ink); text-decoration: none; }
.log-day i { display: grid; place-items: center; border-radius: 50%; font-style: normal; }
.log-day b { color: #0f2036; font-stretch: var(--narrow); font-weight: 640; font-size: .95rem; line-height: 1; font-variant-numeric: tabular-nums; }
.log-day span { color: var(--muted); font-size: .82rem; font-variant-numeric: tabular-nums; }
.log-day .today { color: var(--accent); font-weight: 640; }
.log-row p { margin: 0; text-align: right; line-height: 1.2; font-variant-numeric: tabular-nums; }
.log-row strong { display: block; font-stretch: var(--narrow); font-weight: 640; font-size: 1.1rem; }
.log-row p span { color: var(--muted); font-size: .88rem; }
.log-older { width: 100%; margin-top: 20px; }
</style>
