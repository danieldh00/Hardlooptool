<script setup lang="ts">
import { computed, defineAsyncComponent, type Component } from 'vue'
import { useRoute } from 'vue-router'

import ListRow from '@/components/ui/ListRow.vue'
import PageHeader from '@/components/ui/PageHeader.vue'

/** "Inzicht": a list of screens that look across all trainings, one sub page each (`#/inzicht/<page>`). */
const route = useRoute()

interface Page {
  title: string
  hint: string
  component: Component
}
const pages: Record<string, Page> = {
  log: { title: 'Trainingslog', hint: 'alles per week', component: defineAsyncComponent(() => import('./insight/TrainingLog.vue')) },
  vorm: { title: 'Conditie en vorm', hint: 'fit, moe of uitgerust', component: defineAsyncComponent(() => import('./insight/FormInsight.vue')) },
  doelen: { title: 'Doelen', hint: 'week, maand, jaar', component: defineAsyncComponent(() => import('./insight/GoalsInsight.vue')) },
  warmtekaart: { title: 'Warmtekaart', hint: 'overal waar je was', component: defineAsyncComponent(() => import('./insight/HeatInsight.vue')) },
  ontdekken: { title: 'Ontdek je omgeving', hint: 'paden waar je nooit was', component: defineAsyncComponent(() => import('./insight/ExploreInsight.vue')) },
  rondjes: { title: 'Vaste rondjes', hint: 'zelfde route, andere dag', component: defineAsyncComponent(() => import('./insight/RoutesInsight.vue')) },
  segmenten: { title: 'Segmenten', hint: 'je eigen meetstukken', component: defineAsyncComponent(() => import('./insight/SegmentsInsight.vue')) },
  vergelijken: { title: 'Vergelijken', hint: 'met vorige maand of jaar', component: defineAsyncComponent(() => import('./insight/CompareInsight.vue')) },
}
const page = computed(() => (typeof route.params.page === 'string' ? pages[route.params.page] : undefined))
</script>

<template>
  <section class="insight">
    <template v-if="page">
      <PageHeader
        :title="page.title"
        back="Inzicht"
        back-to="/inzicht"
      />
      <component :is="page.component" />
    </template>
    <template v-else>
      <PageHeader
        title="Inzicht"
        back="Meer"
      />
      <nav
        class="screens"
        aria-label="Inzicht"
      >
        <ListRow
          v-for="(item, key) in pages"
          :key="key"
          :to="`/inzicht/${key}`"
          :title="item.title"
          :hint="item.hint"
        />
      </nav>
    </template>
  </section>
</template>
