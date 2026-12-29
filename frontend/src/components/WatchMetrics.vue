<script setup lang="ts">
import { computed } from 'vue'

import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import type { Activity } from '@/domain/types'
import { effectText, formRows, loadRows } from '@/domain/watch-metrics'

/** What the watch says about one training: load and effect, power and running form. */
const props = defineProps<{ activity: Activity }>()
const effect = computed(() => effectText(props.activity))
const lists = computed(() =>
  [
    { title: 'Zwaarte volgens je horloge', intro: effect.value, rows: loadRows(props.activity) },
    { title: 'Vermogen en pas', intro: null, rows: formRows(props.activity) },
  ].filter((list) => list.rows.length > 0 || list.intro !== null),
)
</script>

<template>
  <AppCard
    v-for="list in lists"
    :key="list.title"
    :title="list.title"
  >
    <p v-if="list.intro">
      {{ list.intro }}
    </p>
    <ul class="records">
      <li
        v-for="row in list.rows"
        :key="row.label"
      >
        <span>{{ row.label }}</span><strong>{{ row.value }}</strong>
        <HintText v-if="row.hint">
          {{ row.hint }}
        </HintText>
      </li>
    </ul>
  </AppCard>
</template>

<style scoped>
.card { margin-top: var(--sp-6); }
</style>
