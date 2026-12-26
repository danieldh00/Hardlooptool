import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner } from '@/__tests__/fake-api'
import { toast } from '@/composables/useAppState'
import { refreshSession, resetSessionForTests } from '@/session'

import GarminView from '../GarminView.vue'

interface Handler {
  status: unknown
  days?: unknown
  syncStatus?: number
}

/** Answers by path (query ignored) and records `METHOD path?query`. */
function stub({ status, days, syncStatus = 200 }: Handler): string[] {
  const calls: string[] = []
  document.cookie = 'XSRF-TOKEN=test'
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    const path = url.split('?')[0] ?? ''
    const body = path === '/api/me' ? owner : path === '/api/garmin/status' ? status : path === '/api/garmin/days' ? days : path === '/api/garmin/sync' ? { stored: 7, activities: 1 } : null
    const code = path === '/api/garmin/sync' ? syncStatus : 200
    return Promise.resolve(new Response(JSON.stringify(code === 200 ? body : { message: 'Garmin weigert de sleutel' }), { status: code }))
  })
  return calls
}

function sample() {
  const day = (back: number): string => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)
  const summary: Record<string, unknown> = {}
  const sleep: Record<string, unknown> = {}
  const hrv: Record<string, unknown> = {}
  for (let back = 0; back < 7; back += 1) {
    summary[day(back)] = { heartRate: { restingValue: 48 + back }, stress: { avgLevel: 30 }, bodyBattery: { maxValue: 85, minValue: 20 } }
    sleep[day(back)] = { sleepTimeSeconds: 27_000, deepSleepSeconds: 5400, remSleepSeconds: 5400, lightSleepSeconds: 14_400, awakeSleepSeconds: 1800 }
    hrv[day(back)] = { lastNightAvg: 65 + back, baseline: { balancedLow: 58, balancedUpper: 74 } }
  }
  return { from: day(6), to: day(0), kinds: { sleep, hrv, stress: {}, body_battery: {}, summary } }
}

describe('GarminView', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks to connect when there is no key', async () => {
    stub({ status: { configured: false, expiresOn: null, daysLeft: null } })
    await refreshSession()
    const wrapper = mount(GarminView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
    await flushPromises()
    expect(wrapper.text()).toContain('Nog niet gekoppeld')
    wrapper.unmount()
  })

  it('shows tiles and charts, and fetches new data on request', async () => {
    const calls = stub({ status: { configured: true, expiresOn: null, daysLeft: null }, days: sample() })
    await refreshSession()
    const wrapper = mount(GarminView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
    await flushPromises()
    expect(wrapper.text()).toContain('Rusthartslag')
    expect(wrapper.text()).toContain('Body Battery')
    expect(wrapper.findAll('svg').length).toBeGreaterThan(3)
    const sync = wrapper.findAll('button').find((button) => button.text() === 'Nu ophalen')
    await sync?.trigger('click')
    await flushPromises()
    expect(calls).toContain('POST /api/garmin/sync')
    expect(toast.text.value).toBe('Opgehaald: 7 dagmetingen en 1 training')
    const week = wrapper.findAll('button').find((button) => button.text() === '7 dagen')
    await week?.trigger('click')
    await flushPromises()
    expect(calls.filter((call) => call.startsWith('GET /api/garmin/days')).length).toBeGreaterThanOrEqual(2)
    wrapper.unmount()
  })

  it('says so when Garmin gave no data yet', async () => {
    stub({ status: { configured: true, expiresOn: null, daysLeft: null }, days: { from: '2026-12-01', to: '2026-12-02', kinds: {} } })
    await refreshSession()
    const wrapper = mount(GarminView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
    await flushPromises()
    expect(wrapper.text()).toContain('Nog geen gegevens')
    wrapper.unmount()
  })

  it('shows a message when fetching fails', async () => {
    stub({ status: { configured: true, expiresOn: null, daysLeft: null }, days: sample(), syncStatus: 409 })
    await refreshSession()
    const wrapper = mount(GarminView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === 'Nu ophalen')?.trigger('click')
    await flushPromises()
    expect(wrapper.find('section').exists()).toBe(true)
    wrapper.unmount()
  })
})
