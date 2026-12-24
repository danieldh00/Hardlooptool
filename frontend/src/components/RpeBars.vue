<script setup lang="ts">
/** How hard it felt, 1 to 10, as ten rising bars that fill up to the chosen one. 0 = not chosen. */
const model = defineModel<number>({ required: true })
</script>

<template>
  <div class="rpe-grid">
    <label
      v-for="n in 10"
      :key="n"
      :class="[`rpe-${String(n)}`, { on: n <= model }]"
      :style="{ '--h': `${String(34 + n * 6.6)}%` }"
    ><input
      v-model.number="model"
      type="radio"
      name="rpe"
      :value="n"
    ><span>{{ n }}</span></label>
  </div>
</template>
