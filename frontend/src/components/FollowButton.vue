<script setup lang="ts">
import { scroller } from '@/scroller'
import AppButton from '@/components/ui/AppButton.vue'
import { saveProfile } from '@/domain/app-data'
import { showToast, syncNow } from '@/composables/useAppState'

/** "⭐ Dit schema volgen" / "Niet meer volgen": stores the followed programme in the profile. */
const props = defineProps<{ id: string; followed: boolean }>()

function follow(programId: string): void {
  saveProfile({ activeProgram: programId || null })
  void syncNow()
  showToast(programId ? 'Dit schema volg je nu' : 'Je volgt geen schema meer')
  scroller().scrollTo(0, 0)
}

</script>

<template>
  <AppButton
v-if="followed"
    size="small"
    data-follow=""
    @click="follow('')"
  >
    Niet meer volgen
  </AppButton>
  <AppButton
v-else
    size="small"
    :data-follow="props.id"
    @click="follow(props.id)"
  >
    Dit schema volgen
  </AppButton>
</template>
