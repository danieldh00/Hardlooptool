<script setup lang="ts">
import { computed } from 'vue'

import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import { readTypedTime } from '@/domain/typed-time'
import { formatSpoken } from '@/domain/workout'

/** Text field for a duration. Says which time it reads, so a slip of the finger is seen before saving. */
defineOptions({ inheritAttrs: false })
const model = defineModel<string>({ required: true })
defineProps<{ label: string; error?: string }>()

const read = computed(() => {
  const seconds = readTypedTime(model.value)
  return seconds > 0 ? formatSpoken(seconds) : ''
})
</script>

<template>
  <FormField
    v-model="model"
    :label="label"
    :error="error"
    type="text"
    inputmode="decimal"
    autocomplete="off"
    placeholder="mm:ss of u:mm:ss"
    v-bind="$attrs"
  />
  <HintText
    v-if="read && !error"
    class="time-read"
  >
    {{ read }}
  </HintText>
</template>
