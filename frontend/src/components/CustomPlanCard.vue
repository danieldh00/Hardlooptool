<script setup lang="ts">
import PageHeader from '@/components/ui/PageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import { CUSTOM_PROGRAM, formatDay, isoDay, plansList } from '@/domain/app-data'
import * as Workout from '@/domain/workout'

import FollowButton from './FollowButton.vue'

/** Card for the plan made by the Coach: progress and the next training. */
defineProps<{ followed: boolean }>()

const plan = computed(() => {
  const plans = plansList()
  return plans.find((candidate) => candidate.next) ?? plans[plans.length - 1]
})
</script>

<template>
  <section>
    <PageHeader :title="`${followed ? '⭐ Mijn schema' : 'Schema'}: op maat`">
      <FollowButton
        :id="CUSTOM_PROGRAM"
        :followed="followed"
      />
    </PageHeader>
    <AppCard as="article" class="program">
      <template v-if="plan">
        <p class="notes">
          {{ plan.name }} · {{ plan.first ? formatDay(plan.first) : '' }} t/m {{ plan.last ? formatDay(plan.last) : '' }}
        </p>
        <div class="program-progress">
          <span :style="{ width: `${String(plan.count ? (plan.finished / plan.count) * 100 : 0)}%` }" />
        </div>
        <HintText>
          {{ plan.finished }} van {{ plan.count }} trainingen gedaan
        </HintText>
        <div
          v-if="plan.next"
          class="program-next"
        >
          <div>
            <strong>Volgende: {{ plan.next.t.name }}</strong>
            <HintText as="span">{{ plan.next.d === isoDay() ? 'Vandaag' : formatDay(plan.next.d) }} · {{ Workout.outline(plan.next.t) }}</HintText>
          </div>
          <AppButton
            variant="primary"
            :to="`/run/${encodeURIComponent(plan.next.t.id)}`"
          >
            ▶ Start
          </AppButton>
        </div>
        <p v-else>
          <strong>🎉 Schema afgerond!</strong>
        </p>
      </template>
      <p
        v-else
        class="muted"
      >
        Nog geen schema op maat. Maak er een bij de Coach.
      </p>
      <div class="actions">
        <AppButton
          size="small"
          to="/coach"
        >
          Naar de Coach
        </AppButton> <AppButton
          size="small"
          to="/plan"
        >
          Planning
        </AppButton>
      </div>
    </AppCard>
  </section>
</template>
