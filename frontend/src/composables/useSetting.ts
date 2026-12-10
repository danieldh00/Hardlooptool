import { computed, type WritableComputedRef } from 'vue'

import { Store, type Settings } from '@/domain/storage'

/** Two-way binding to one device setting (`hl:settings`), for `v-model`. */
export function useSetting<K extends keyof Settings>(key: K): WritableComputedRef<Settings[K]> {
  return computed({
    get: () => Store.settings()[key],
    set: (value) => {
      Store.saveSettings({ [key]: value })
    },
  })
}
