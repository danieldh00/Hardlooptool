<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import KmSplits from '@/components/KmSplits.vue'
import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import ZoneTimes from '@/components/ZoneTimes.vue'
import { currentVdot, profile, speedText } from '@/domain/app-data'
import type { Streams } from '@/domain/analysis'
import { loadCompared, loadOf } from '@/domain/condition'
import { hrEdges, flatPace, splits as splitsOf, timeInHrZones, timeInPaceZones } from '@/domain/effort'
import { pastWeather, weatherLine, type PastWeather } from '@/domain/past-weather'
import { sessions } from '@/domain/sessions'
import { sportOf } from '@/domain/sport'
import { Store, track } from '@/domain/storage'
import type { Run } from '@/domain/types'
import { formatPace } from '@/domain/zones'

/** How hard a training was: its load, time per heart-rate and pace zone, the kilometres and the weather. */
const props = defineProps<{ run: Run; streams: Streams | null }>()

const sport = computed(() => sportOf(props.run))
const onFoot = computed(() => ['run', 'walk', 'hike'].includes(sport.value))
const paceText = (pace: number): string => speedText(sport.value, 1000 / pace)

const load = computed(() => {
  track()
  const { maxHr, restHr } = profile()
  const heart = maxHr && restHr ? { max: maxHr, rest: restHr } : null
  const all = sessions(Store.history.all(), Store.activities.all())
  const at = props.run.activity?.startedAt ?? props.run.startedAt
  const session = all.find((item) => item.at === at && item.sport === sport.value)
  if (!session || session.minutes < 1) return null
  return { value: Math.round(loadOf(session, heart)), compared: loadCompared(session, all, heart) }
})
const COMPARED = { much: 'Veel zwaarder dan je gewend bent.', more: 'Zwaarder dan een gewone training.', usual: 'Een gewone training voor jou.', less: 'Lichter dan een gewone training.' }

const heartZones = computed(() => {
  track()
  const edges = hrEdges(profile())
  return props.streams?.hr && edges ? timeInHrZones(props.streams, edges) : null
})
const needsEdges = computed(() => Boolean(props.streams?.hr) && !heartZones.value && !hrEdges(profile()))
const paceZones = computed(() => {
  const vdot = currentVdot()
  return sport.value === 'run' && props.streams && vdot ? timeInPaceZones(props.streams, vdot) : null
})
const splitList = computed(() => (props.streams && (onFoot.value || sport.value === 'ride') ? splitsOf(props.streams, sport.value === 'ride' ? 5000 : 1000) : []))
const flat = computed(() => (props.streams && onFoot.value ? flatPace(props.streams) : null))

const weather = ref<PastWeather | null>(null)
watch(
  // Loose values: a new list with the same place in it is no reason to ask for the weather again.
  [() => props.run.id, () => props.streams?.ll?.[0]?.[0], () => props.streams?.ll?.[0]?.[1]] as const,
  async ([id, lat, lon]) => {
    weather.value = null
    if (lat === undefined || lon === undefined) return
    const found = await pastWeather(props.run.startedAt + (props.run.elapsed * 1000) / 2, lat, lon).catch(() => null)
    if (props.run.id === id) weather.value = found
  },
  { immediate: true },
)
</script>

<template>
  <div class="training-effort">
    <p v-if="weather">
      {{ weatherLine(weather) }}
    </p>
    <p v-if="load">
      Belasting <strong>{{ load.value }}</strong>. {{ load.compared ? COMPARED[load.compared] : '' }}
    </p>
    <AppCard
      v-if="heartZones"
      title="Tijd per hartslagzone"
    >
      <ZoneTimes
        :zones="heartZones"
        :format="String"
        unit="bpm"
        tone="heart"
      />
    </AppCard>
    <HintText v-else-if="needsEdges">
      Vul bij <RouterLink to="/coach">
        Coach
      </RouterLink> je maximale hartslag in om de tijd per hartslagzone te zien.
    </HintText>
    <AppCard
      v-if="paceZones"
      title="Tijd per tempozone"
    >
      <ZoneTimes
        :zones="paceZones"
        :format="formatPace"
        unit="/km"
        tone="pace"
      />
    </AppCard>
    <AppCard
      v-if="splitList.length > 1"
      :title="sport === 'ride' ? 'Per 5 kilometer' : 'Per kilometer'"
    >
      <HintText v-if="flat">
        Op vlak terrein was dit {{ paceText(flat) }} geweest.
      </HintText>
      <KmSplits
        :splits="splitList"
        :pace-text="paceText"
        :speed-label="sport === 'ride' ? 'Snelheid' : 'Tempo'"
      />
    </AppCard>
  </div>
</template>

<style scoped>
.training-effort { margin-top: 18px; }
.training-effort > p { margin: 0 0 12px; }
.training-effort p strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; }
</style>
