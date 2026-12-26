<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import { effortsOn, loadTracks, segments, tracked, type EffortRow } from '@/composables/useTracks'
import { speedText } from '@/domain/app-data'
import type { Streams } from '@/domain/analysis'
import type { SportKind } from '@/domain/sport'
import { sameRoute } from '@/domain/tracks'
import { formatDuration } from '@/domain/workout'
import EffortList from '@/views/insight/EffortList.vue'
import SegmentMaker from '@/views/insight/SegmentMaker.vue'

/** Where this training went, against earlier ones: the same route and the own segments on it. */
const props = defineProps<{ activityId: string; sport: SportKind; streams: Streams; track: [number, number][] }>()
onMounted(loadTracks)

const self = computed(() => tracked.value.find(({ session }) => session.activityId === props.activityId))
const pace = (seconds: number): string => speedText(props.sport, 1000 / seconds)

/** Seconds per kilometre: the distance of the same route differs a little every time. */
const sameRows = computed<EffortRow[]>(() => {
  const mine = self.value
  if (!mine) return []
  return tracked.value
    .filter((item) => item.session.sport === props.sport && item.session.km > 0 && item.session.minutes > 0 && (item === mine || sameRoute(mine.shape, item.shape)))
    .map(({ session }) => ({ id: session.id, day: session.day, seconds: (session.minutes * 60) / session.km, detail: [formatDuration(Math.round(session.minutes * 60)), session.avgHr ? `${String(Math.round(session.avgHr))} bpm` : ''].filter(Boolean).join(', ') }))
})
const verdict = computed(() => {
  const mine = sameRows.value.find((row) => row.id === self.value?.session.id)
  const others = sameRows.value.filter((row) => row !== mine)
  if (!mine || others.length === 0) return ''
  const place = others.filter((row) => row.seconds < mine.seconds).length + 1
  const average = others.reduce((sum, row) => sum + row.seconds, 0) / others.length
  const part = Math.round((average / mine.seconds - 1) * 100)
  const compared = part === 0 ? 'even snel als' : `${String(Math.abs(part))}% ${part > 0 ? 'sneller' : 'langzamer'} dan`
  return `${place === 1 ? 'Je snelste' : `Je ${String(place)}e tijd`} van ${String(sameRows.value.length)} keer, ${compared} gemiddeld.`
})

const own = computed(() =>
  segments.value
    .map((segment) => ({ segment, efforts: effortsOn(segment) }))
    .flatMap(({ segment, efforts }) => {
      const mine = efforts.find((effort) => effort.session.activityId === props.activityId)
      // Whole seconds, as shown: equal times share a place.
      return mine ? [{ segment, mine, place: efforts.filter((effort) => Math.round(effort.seconds) < Math.round(mine.seconds)).length + 1, count: efforts.length, behind: mine.seconds - (efforts[0]?.seconds ?? 0) }] : []
    }),
)
const making = ref(false)
</script>

<template>
  <AppCard
    v-if="sameRows.length > 1"
    title="Zelfde route"
  >
    <p>{{ verdict }}</p>
    <EffortList
      :rows="sameRows"
      :current="self?.session.id"
      :time="(row) => pace(row.seconds)"
      label="Tijden op deze route"
    />
  </AppCard>
  <AppCard title="Segmenten">
    <ul v-if="own.length">
      <li
        v-for="{ segment, mine, place, count, behind } in own"
        :key="segment.id"
      >
        <RouterLink to="/inzicht/segmenten">
          <span>{{ segment.name }}<small>{{ count === 1 ? 'eerste keer' : place === 1 ? `je snelste van ${String(count)}` : `${String(place)}e van ${String(count)}, ${formatDuration(Math.round(behind))} achter je snelste` }}</small></span>
          <strong>{{ formatDuration(Math.round(mine.seconds)) }}</strong>
        </RouterLink>
      </li>
    </ul>
    <p
      v-else
      class="muted"
    >
      Kies een stuk van deze route, dan zie je voortaan elke keer je tijd erop.
    </p>
    <AppButton @click="making = true">
      Segment maken
    </AppButton>
  </AppCard>
  <SegmentMaker
    v-if="making"
    :sport="sport"
    :streams="streams"
    :track="track"
    @close="making = false"
  />
</template>

<style scoped>
ul { margin: 0 0 14px; padding: 0; list-style: none; }
li a { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--line); color: var(--text); text-decoration: none; }
small { display: block; color: var(--muted); font-size: .9rem; }
strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; font-variant-numeric: tabular-nums; }
</style>
