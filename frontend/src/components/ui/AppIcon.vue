<script setup lang="ts">
/** Line icon (24 px grid, stroke follows the text colour). Unknown names render nothing. */
export type IconName =
  | 'home' | 'steps' | 'plan' | 'route' | 'globe' | 'body' | 'coach' | 'more' | 'watch' | 'edit' | 'trash' | 'calendar' | 'chevron' | 'play' | 'search' | 'pin' | 'settings'
  | 'history' | 'chart' | 'palette' | 'volume' | 'cloud' | 'activity' | 'heart' | 'bell' | 'lock' | 'unlock' | 'key' | 'plug' | 'refresh'
  | 'download' | 'upload' | 'check' | 'close' | 'alert' | 'link' | 'flag' | 'flame' | 'star' | 'stop' | 'prev' | 'next' | 'pause' | 'expand' | 'shrink' | 'dot' | 'copy'

const PATHS: Record<IconName, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  steps: 'M7.5 3C5.5 3 5 5.5 5 8s1 5 1 5h4s1-2.5 1-5-1.5-5-3.5-5zM6 15.5h4v1a2 2 0 0 1-4 0zM16.5 7C14.5 7 13 9.5 13 12s1 5 1 5h4s1-2.5 1-5-.5-5-2.5-5zM14 19.5h4v.5a2 2 0 0 1-4 0z',
  plan: 'M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18M8 3v4M16 3v4',
  route: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  body: 'M12 2.5a2.2 2.2 0 100 4.4 2.2 2.2 0 000-4.4zM5 9.5l5-1h4l5 1M10 8.5l-.4 6L8.5 21.5M14 8.5l.4 6 1.1 7M9.6 14.5h4.8',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3.6 6 3.6 9s-.6 6-3.6 9c-3-3-3.6-6-3.6-9S9 6 12 3z',
  coach: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  watch: 'M8 6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2zM9 4l.5-2h5L15 4M9 20l.5 2h5l.5-2',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  calendar: 'M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18M8 3v4M16 3v4',
  chevron: 'M9 6l6 6-6 6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  play: 'M7 4l13 8-13 8z',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM21 21l-5-5',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
  history: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  chart: 'M4 19V5M4 19h16M8 15l4-4 3 3 5-6',
  palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 0 0 3-3c0-5-4-11-8-11zM7.5 11h.01M10 7.5h.01M15 8h.01',
  volume: 'M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11',
  cloud: 'M7 18a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 8.5 4.5 4.5 0 0 1 17 18z',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2',
  key: 'M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM11 12l9-9M16 7l3 3',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  refresh: 'M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 10l5-5 5 5M5 20h14',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  stop: 'M6 6h12v12H6z',
  prev: 'M6 5v14M19 5L9 12l10 7z',
  next: 'M18 5v14M5 5l10 7-10 7z',
  pause: 'M8 5v14M16 5v14',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  dot: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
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
      :fill="['play', 'stop', 'dot', 'prev', 'next'].includes(name) ? 'currentColor' : 'none'"
    />
  </svg>
</template>
