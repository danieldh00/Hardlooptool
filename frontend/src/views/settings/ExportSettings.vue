<script setup lang="ts">
import AppButton from '@/components/ui/AppButton.vue'
import { exportExcel } from '@/composables/useExport'

/** Settings > "Exporteren naar Excel". */
</script>

<template>
  <AppButton @click="exportExcel">
    📊 Geschiedenis en planning naar Excel
  </AppButton>
</template>
