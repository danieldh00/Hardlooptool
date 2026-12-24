<script setup lang="ts">
import { watch } from 'vue'

import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { applyTheme, THEMES } from '@/composables/useTheme'
import { useSetting } from '@/composables/useSetting'

/** Settings > "Weergave": what to show and the colour theme, stored per device. */
const theme = useSetting('theme')
const showSchemas = useSetting('showSchemas')
const showTrainings = useSetting('showTrainings')
const showWatch = useSetting('showWatch')

watch(theme, (value) => {
  applyTheme(value)
})
</script>

<template>
  <HintText>Dit geldt alleen op dit toestel. Wat je uitzet verdwijnt overal, maar wordt niet verwijderd: je schema's en je voortgang komen terug zodra je het weer aanzet.</HintText>
  <ListRow
    v-model="showSchemas"
    label="Schema's"
    hint="Op Vandaag, in Plan en bij de Coach"
  />
  <ListRow
    v-model="showTrainings"
    label="Mijn trainingen op Vandaag"
    hint="De lijst met eigen trainingen en voorbeelden"
  />
  <ListRow
    v-model="showWatch"
    label="Naar Watch"
    hint="Trainingen als Apple-workout downloaden"
  />
  <h3>Kleuren</h3>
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
</template>
