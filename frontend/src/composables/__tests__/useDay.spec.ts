import { afterEach, describe, expect, it, vi } from 'vitest'

import { storeVersion } from '@/domain/storage'

import { currentDay, refreshDay } from '../useDay'

afterEach(() => { vi.useRealTimers() })

describe('currentDay', () => {
  it('moves on after midnight and has the lists computed again, once', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 24, 23, 59))
    refreshDay()
    expect(currentDay.value).toBe('2026-12-24')
    const version = storeVersion.value
    vi.setSystemTime(new Date(2026, 11, 25, 0, 1))
    refreshDay()
    refreshDay()
    expect(currentDay.value).toBe('2026-12-25')
    expect(storeVersion.value).toBe(version + 1)
  })
})
