<script setup lang="ts">
import { watch } from 'vue'

import HintText from '@/components/ui/HintText.vue'
import RadioRow from '@/components/ui/RadioRow.vue'
import { applyTheme, THEMES } from '@/composables/useTheme'
import { useSetting } from '@/composables/useSetting'

/** Settings > "Weergave": colour theme, stored per device. */
const theme = useSetting('theme')

watch(theme, (value) => {
  applyTheme(value)
})
</script>

<template>
  <HintText>Het thema geldt alleen op dit toestel.</HintText>
  <RadioRow
    v-for="t in THEMES"
    :key="t.id"
    v-model="theme"
    name="theme"
    :value="t.id"
    :label="t.label"
    :hint="t.hint"
  />
</template>
