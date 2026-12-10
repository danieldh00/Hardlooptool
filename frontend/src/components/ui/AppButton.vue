<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

/** The one button: `to` renders a router link, `href` a plain link, otherwise a `<button>` (type "button" unless set). */
const props = withDefaults(
  defineProps<{ variant?: 'primary' | 'danger' | 'ghost' | 'huge'; size?: 'small'; to?: string; href?: string; type?: 'button' | 'submit'; disabled?: boolean }>(),
  { variant: undefined, size: undefined, to: undefined, href: undefined, type: 'button', disabled: false },
)
const classes = computed(() => ['btn', props.variant, props.size])
</script>

<template>
  <RouterLink
    v-if="to"
    :class="classes"
    :to="to"
  >
    <slot />
  </RouterLink>
  <a
    v-else-if="href"
    :class="classes"
    :href="href"
  >
    <slot />
  </a>
  <button
    v-else
    :class="classes"
    :type="type"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>
