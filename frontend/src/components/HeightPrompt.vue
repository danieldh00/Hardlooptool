<script setup lang="ts">
import { ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import { athleteSex, changePhysique } from '@/composables/useAthlete'
import { useSetting } from '@/composables/useSetting'
import { useSubmit } from '@/composables/useSubmit'
import HeightWall from '@/studio/HeightWall.vue'
import { AVERAGE } from '@/studio/stature'

/** Asks for the height once. Closing it is an answer too: the average is drawn until it is filled in under Meer. */
const height = ref(Math.round(AVERAGE[athleteSex.value] * 100))
const asked = useSetting('heightAsked')
const { busy, error, run } = useSubmit()
</script>

<template>
  <SheetPanel
    open
    title="Hoe lang ben je?"
    @close="asked = true"
  >
    <HeightWall v-model="height" />
    <HintText>{{ error || 'Dan loopt je atleet op ware grootte. Wijzigen kan altijd bij Meer, Jouw atleet.' }}</HintText>
    <div class="actions">
      <AppButton
        variant="primary"
        :disabled="busy"
        @click="run(() => changePhysique({ heightCm: height }))"
      >
        Dit ben ik
      </AppButton>
      <AppButton @click="asked = true">
        Niet nu
      </AppButton>
    </div>
  </SheetPanel>
</template>
