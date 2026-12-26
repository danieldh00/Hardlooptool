<script setup lang="ts">
import { computed, onMounted } from 'vue'

import HintText from '@/components/ui/HintText.vue'
import { minutesText } from '@/composables/useWeek'
import { loadTracks, tracked } from '@/composables/useTracks'
import { speedText } from '@/domain/app-data'
import { SPORT_COLORS, SPORT_NAMES, SPORTS } from '@/domain/sport'
import { groupRoutes } from '@/domain/tracks'
import LineShape from '@/views/insight/LineShape.vue'
import TracksState from '@/views/insight/TracksState.vue'

/** Routes that were done more than once; the last training on one opens with all times side by side. */
onMounted(loadTracks)

const routes = computed(() => {
  const newest = tracked.value.filter(({ session }) => session.km > 0 && session.minutes > 0).reverse()
  return SPORTS.flatMap((sport) => groupRoutes(newest.filter(({ session }) => session.sport === sport)))
    .map((group) => {
      // Newest first, so the first one is the last time it was done.
      const last = group[0]
      const best = group.reduce((a, b) => (b.session.km / b.session.minutes > a.session.km / a.session.minutes ? b : a))
      return last && { last, best: best.session, count: group.length, km: group.reduce((sum, { session }) => sum + session.km, 0) / group.length }
    })
    .filter((route) => route !== undefined)
    .sort((a, b) => b.count - a.count || b.last.session.at - a.last.session.at)
})
const date = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
</script>

<template>
  <div>
    <TracksState v-if="tracked.length === 0" />
    <p
      v-else-if="routes.length === 0"
      class="muted"
    >
      Je hebt nog geen route twee keer gedaan.
    </p>
    <ul v-else>
      <li
        v-for="route in routes"
        :key="route.last.session.id"
      >
        <RouterLink :to="`/analyse/${encodeURIComponent(route.last.session.id)}`">
          <LineShape
            :line="route.last.line"
            :color="SPORT_COLORS[route.last.session.sport]"
          />
          <span>
            <b>{{ route.km.toLocaleString('nl-NL', { maximumFractionDigits: 1 }) }} km, {{ route.count }} keer</b>
            <small>{{ SPORT_NAMES[route.last.session.sport] }}, laatst op {{ date(route.last.session.day) }}</small>
            <small>Snelste: {{ minutesText(route.best.minutes) }}, {{ speedText(route.best.sport, (route.best.km * 1000) / (route.best.minutes * 60)) }}</small>
          </span>
        </RouterLink>
      </li>
    </ul>
    <HintText v-if="routes.length">
      Een route telt als dezelfde als je bijna overal over dezelfde weg ging. De richting en het startpunt maken niet uit.
    </HintText>
  </div>
</template>

<style scoped>
ul { margin: 0 0 16px; padding: 0; list-style: none; }
li { border-bottom: 1px solid var(--line); }
a { display: grid; grid-template-columns: 60px 1fr; gap: 16px; align-items: center; padding: 14px 0; color: var(--text); text-decoration: none; }
b { display: block; font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; line-height: 1.2; }
small { display: block; color: var(--muted); font-size: .92rem; }
</style>
