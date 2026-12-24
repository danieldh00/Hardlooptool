import { Store, type Settings } from '@/domain/storage'

export type Theme = Settings['theme']

export const THEMES: { id: Theme; label: string; hint: string }[] = [
  { id: 'A', label: 'Nacht', hint: 'Donkerblauw met groen (standaard)' },
  { id: 'B', label: 'Ritme', hint: 'Zwart met limoengroen, hoog contrast' },
  { id: 'C', label: 'Daglicht', hint: 'Licht en warm, goed leesbaar in de zon' },
]

/** Puts the theme on `<html data-theme>`; unknown values fall back to A. */
export function applyTheme(theme: string): void {
  const id = THEMES.some((t) => t.id === theme) ? theme : 'A'
  document.documentElement.dataset.theme = id
}

/** Applies the theme stored on this device (`hl:settings`); call once before mounting. */
export function initTheme(): void {
  applyTheme(Store.settings().theme)
}
