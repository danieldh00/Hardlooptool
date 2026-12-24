<script setup lang="ts">
import type { SportKind } from '@/domain/sport'
import SceneStage from '@/studio/SceneStage.vue'

/** Opening of a screen: a low landscape with the athlete, the name of the screen and one line about what matters now. */
withDefaults(defineProps<{ sport: SportKind; title: string; effort?: number }>(), { effort: 0.35 })
</script>

<template>
  <SceneStage
    class="screen-scene"
    :sport="sport"
    :title="title"
    :effort="effort"
    :max-fps="30"
  >
    <div class="screen-scene-text">
      <slot />
    </div>
  </SceneStage>
</template>
