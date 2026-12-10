import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isOnline, online, showToast, statusText, toast, updateStatus } from '../useAppState'

describe('useAppState', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    online.value = true
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows a toast for three seconds', () => {
    showToast('Opgeslagen')
    expect(toast.text.value).toBe('Opgeslagen')
    expect(toast.visible.value).toBe(true)
    vi.advanceTimersByTime(3000)
    expect(toast.visible.value).toBe(false)
  })

  it('shows a status only when offline', () => {
    updateStatus()
    expect(statusText.value).toBe('')
    online.value = false
    updateStatus()
    expect(statusText.value).toBe('Offline — alles werkt gewoon door')
    expect(isOnline()).toBe(false)
  })
})
