<script setup lang="ts">
/** Line icon (24 px grid, stroke follows the text colour). Unknown names render nothing. */
export type IconName = 'home' | 'plan' | 'route' | 'coach' | 'more' | 'watch' | 'edit' | 'trash' | 'calendar' | 'chevron' | 'play' | 'search' | 'pin' | 'settings'

const PATHS: Record<IconName, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  plan: 'M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18M8 3v4M16 3v4',
  route: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  coach: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  watch: 'M8 6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2zM9 4l.5-2h5L15 4M9 20l.5 2h5l.5-2',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  calendar: 'M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18M8 3v4M16 3v4',
  chevron: 'M9 6l6 6-6 6',
  play: 'M7 4l13 8-13 8z',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM21 21l-5-5',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
}

defineProps<{ name: string }>()
</script>

<template>
  <svg
    v-if="name in PATHS"
    class="app-icon"
    :class="{ dots: name === 'more' }"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      :d="PATHS[name as IconName]"
      :fill="name === 'play' ? 'currentColor' : 'none'"
    />
  </svg>
</template>
