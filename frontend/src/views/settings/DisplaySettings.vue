<script setup lang="ts">
import { ref, watch } from 'vue'

import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import SubHeading from '@/components/ui/SubHeading.vue'
import { applyTheme, THEMES } from '@/composables/useTheme'
import { chooseAthlete } from '@/composables/useAthlete'
import { useSetting } from '@/composables/useSetting'
import { useSubmit } from '@/composables/useSubmit'
import { session } from '@/session'

/** Settings > "Weergave": colour theme, stored per device. */
const theme = useSetting('theme')
const athlete = ref(session.user?.athlete ?? undefined)
const { error, run } = useSubmit()

watch(athlete, (value) => {
  if (value) void run(() => chooseAthlete(value))
})

watch(theme, (value) => {
  applyTheme(value)
})
</script>

<template>
  <HintText>Het thema geldt alleen op dit toestel.</HintText>
  <ListRow
        v-for="t in THEMES"
    :key="t.id"
    v-model="theme"
    type="radio"
    name="theme"
    :value="t.id"
    :label="t.label"
    :hint="t.hint"
  />
  <SubHeading>Jouw atleet</SubHeading>
  <ListRow
    v-for="option in [{ id: 'male', label: 'Man' }, { id: 'female', label: 'Vrouw' }]"
    :key="option.id"
    v-model="athlete"
    type="radio"
    name="athlete"
    :value="option.id"
    :label="option.label"
  />
  <HintText v-if="error">
    {{ error }}
  </HintText>
</template>
