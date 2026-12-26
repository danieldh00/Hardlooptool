<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import { showToast } from '@/composables/useAppState'
import { ask } from '@/composables/useAsk'
import { deleteSegment, effortsOn, loadTracks, segmentLine, segments, tracked } from '@/composables/useTracks'
import type { SegmentRecord } from '@/api/tracks'
import { speedText } from '@/domain/app-data'
import { SPORT_COLORS, sportOf } from '@/domain/sport'
import { formatDuration } from '@/domain/workout'
import EffortList from '@/views/insight/EffortList.vue'
import LineShape from '@/views/insight/LineShape.vue'
import TracksState from '@/views/insight/TracksState.vue'

/** The own segments with every time on them. A segment is made from a training. */
onMounted(loadTracks)

const items = computed(() => segments.value.map((segment) => ({ segment, sport: sportOf(segment), efforts: effortsOn(segment) })))
const open = ref('')
const rows = (efforts: ReturnType<typeof effortsOn>, segment: SegmentRecord) =>
  efforts.map((effort) => ({ id: effort.session.id, day: effort.session.day, seconds: effort.seconds, detail: speedText(effort.session.sport, segment.distance / effort.seconds) }))

async function remove(segment: SegmentRecord): Promise<void> {
  if (!(await ask({ title: `${segment.name} verwijderen?`, text: 'Je trainingen blijven gewoon staan.', yes: 'Verwijderen', danger: true }))) return
  try {
    await deleteSegment(segment.id)
    showToast('Segment verwijderd')
  } catch {
    showToast('Verwijderen lukte niet. Probeer het opnieuw met verbinding.')
  }
}
</script>

<template>
  <div>
    <p v-if="segments.length === 0">
      Een segment is een vast stuk weg waarop je jezelf vergelijkt, zoals een klim of een rondje om de vijver. Open een training met een kaart en kies daar Segment maken.
    </p>
    <TracksState v-if="tracked.length === 0" />
    <article
      v-for="{ segment, sport, efforts } in items"
      :key="segment.id"
    >
      <button
        type="button"
        class="segment-head"
        :aria-expanded="open === segment.id"
        @click="open = open === segment.id ? '' : segment.id"
      >
        <LineShape
          :line="segmentLine(segment)"
          :color="SPORT_COLORS[sport]"
        />
        <span>
          <b>{{ segment.name }}</b>
          <small>{{ (segment.distance / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 2 }) }} km, {{ efforts.length }} keer gedaan</small>
        </span>
        <strong v-if="efforts[0]">{{ formatDuration(Math.round(efforts[0].seconds)) }}</strong>
      </button>
      <template v-if="open === segment.id">
        <EffortList
          :rows="rows(efforts, segment)"
          :time="(row) => formatDuration(Math.round(row.seconds))"
          :label="`Tijden op ${segment.name}`"
        />
        <AppButton
          size="small"
          variant="danger"
          @click="remove(segment)"
        >
          Verwijderen
        </AppButton>
      </template>
    </article>
  </div>
</template>

<style scoped>
article { padding-bottom: 6px; border-bottom: 1px solid var(--line); }
.segment-head { display: grid; grid-template-columns: 60px 1fr auto; gap: 16px; align-items: center; width: 100%; padding: 14px 0; border: 0; background: none; color: var(--text); font: inherit; text-align: left; }
b { display: block; font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; line-height: 1.2; overflow-wrap: anywhere; }
small { color: var(--muted); font-size: .92rem; }
strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.6rem; font-variant-numeric: tabular-nums; }
</style>
