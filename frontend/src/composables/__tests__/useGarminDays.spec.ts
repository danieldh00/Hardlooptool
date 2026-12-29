import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import { fetchGarminDays, fetchGarminStatus } from '@/api/garmin'

import { refreshDay } from '../useDay'
import { useGarminDays } from '../useGarminDays'

vi.mock('@/api/garmin', () => ({ fetchGarminDays: vi.fn(), fetchGarminStatus: vi.fn() }))

const MINUTE = 60_000
let wrapper: VueWrapper
async function open(): Promise<void> {
  wrapper = mount(defineComponent(() => {
    const days = useGarminDays(30)
    return () => h('p', days.value?.from ?? 'niets')
  }))
  await flushPromises()
}
async function comeBack(after: number): Promise<void> {
  vi.setSystemTime(Date.now() + after)
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 28, 9))
  refreshDay()
  vi.mocked(fetchGarminStatus).mockReset().mockResolvedValue({ configured: true, expiresOn: null, daysLeft: null })
  vi.mocked(fetchGarminDays).mockReset().mockImplementation((from, to) => Promise.resolve({ from, to, kinds: {} } as never))
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
})

describe('Garmin data on an open screen', () => {
  it('is fetched again when the app comes back after a while, and for a new day', async () => {
    await open()
    expect(wrapper.text()).toBe('2026-11-29')
    await comeBack(5 * MINUTE)
    expect(fetchGarminDays).toHaveBeenCalledTimes(1)
    await comeBack(15 * MINUTE)
    expect(fetchGarminDays).toHaveBeenCalledTimes(2)
    vi.setSystemTime(new Date(2026, 11, 29, 7))
    refreshDay()
    await flushPromises()
    expect(wrapper.text()).toBe('2026-11-30')
  })

  it('keeps what it had when fetching fails, and tries again at once', async () => {
    await open()
    vi.mocked(fetchGarminStatus).mockRejectedValueOnce(new Error('offline'))
    await comeBack(20 * MINUTE)
    expect(wrapper.text()).toBe('2026-11-29')
    await comeBack(1000)
    expect(fetchGarminDays).toHaveBeenCalledTimes(2)
  })

  it('stays empty without a key', async () => {
    vi.mocked(fetchGarminStatus).mockResolvedValue({ configured: false, expiresOn: null, daysLeft: null })
    await open()
    expect(wrapper.text()).toBe('niets')
    expect(fetchGarminDays).not.toHaveBeenCalled()
  })
})
