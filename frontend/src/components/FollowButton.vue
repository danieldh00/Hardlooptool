<script setup lang="ts">
import { saveProfile } from '@/domain/app-data'
import { showToast, syncNow } from '@/composables/useAppState'

/** "⭐ Dit schema volgen" / "Niet meer volgen": stores the followed programme in the profile. */
const props = defineProps<{ id: string; followed: boolean }>()

function follow(programId: string): void {
  saveProfile({ activeProgram: programId || null })
  void syncNow()
  showToast(programId ? 'Dit schema volg je nu' : 'Je volgt geen schema meer')
  window.scrollTo(0, 0)
}

</script>

<template>
  <button
    v-if="followed"
    class="btn small"
    data-follow=""
    @click="follow('')"
  >
    Niet meer volgen
  </button>
  <button
    v-else
    class="btn small"
    :data-follow="props.id"
    @click="follow(props.id)"
  >
    ⭐ Dit schema volgen
  </button>
</template>
