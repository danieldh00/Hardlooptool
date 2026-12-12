<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import AppButton from '@/components/ui/AppButton.vue'
import { exportExcel } from '@/composables/useExport'

/** Settings > "Exporteren naar Excel". */
</script>

<template>
  <AppButton @click="exportExcel">
    <AppIcon name="download" /> Geschiedenis en planning naar Excel
  </AppButton>
</template>
