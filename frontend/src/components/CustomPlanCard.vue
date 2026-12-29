<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { CUSTOM_PROGRAM, formatDay, isoDay, plansList } from '@/domain/app-data'

import FollowButton from './FollowButton.vue'

/** Card for the plan made by the Coach: progress and the next training. */
defineProps<{ followed: boolean }>()

const plan = computed(() => {
  const plans = plansList()
  return plans.find((candidate) => candidate.next) ?? plans[plans.length - 1]
})
</script>

<template>
  <section class="schema">
    <h2>{{ plan?.name || 'Schema op maat' }}</h2>
    <template v-if="plan">
      <p class="schema-count">
        <strong>{{ plan.finished }}</strong> van {{ plan.count }} trainingen gedaan<template v-if="plan.last">
          , tot {{ formatDay(plan.last) }}
        </template>
      </p>
      <div
        v-if="plan.next"
        class="session schema-next"
      >
        <h3>{{ plan.next.t.name }}</h3>
        <p>{{ plan.next.d === isoDay() ? 'Vandaag' : formatDay(plan.next.d) }}</p>
        <div class="session-actions">
          <RouterLink
            class="round go"
            :to="`/run/${encodeURIComponent(plan.next.t.id)}`"
            :aria-label="`Start ${plan.next.t.name}`"
          >
            <AppIcon name="play" />
          </RouterLink>
        </div>
      </div>
      <p v-else-if="plan.finished === plan.count">
        Je hebt het hele schema gedaan.
      </p>
      <template v-else>
        <p>Er staat niets meer gepland, {{ plan.count - plan.finished }} gemist.</p>
        <AppButton
          size="small"
          to="/plan"
        >
          Naar Plan
        </AppButton>
      </template>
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
      </AppButton>
      <FollowButton
        :id="CUSTOM_PROGRAM"
        :followed="followed"
      />
    </div>
  </section>
</template>
