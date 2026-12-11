import { beforeEach, describe, expect, it } from 'vitest'

import { Store } from '@/domain/storage'

import { applyTheme, initTheme } from '../useTheme'

describe('useTheme', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
  })

  it('applies a known theme', () => {
    applyTheme('B')
    expect(document.documentElement.dataset.theme).toBe('B')
  })

  it('falls back to A for unknown values', () => {
    applyTheme('Z')
    expect(document.documentElement.dataset.theme).toBe('A')
  })

  it('reads the stored theme on init', () => {
    Store.saveSettings({ theme: 'C' })
    initTheme()
    expect(document.documentElement.dataset.theme).toBe('C')
  })
})
