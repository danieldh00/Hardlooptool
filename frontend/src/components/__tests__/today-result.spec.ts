import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { stubFetch } from '@/__tests__/fake-api'
import type { Activity, Run } from '@/domain/types'

import ResultNotes from '../ResultNotes.vue'
import TodayResult from '../TodayResult.vue'

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }, { path: '/analyse/:id', component: { template: '<div />' } }] })
const plugins = { global: { plugins: [router] } }
const seconds = Array.from({ length: 1801 }, (_, i) => i)
const detail = { activity: { laps: null, bestEfforts: null }, streams: { t: seconds, d: seconds.map((s) => s * 2.8), hr: seconds.map(() => 150) } }
const activity = (id: string): Activity => ({ id, updatedAt: 1, name: 'Loop', sport: 'Run', startedAt: Date.now(), distance: 5040, movingTime: 1800, elapsedTime: 1800 })
const run = (more: Partial<Run> = {}): Run => ({ id: 'auto-1', name: '5 km wk 2: Duurloop', trainingId: 'weg', startedAt: Date.now(), elapsed: 1800, planned: 1860, completed: true, distance: 5040, avgHr: 150, ...more })

let wrapper: VueWrapper | undefined
beforeEach(() => { localStorage.clear() })
afterEach(() => {
  wrapper?.unmount()
  vi.unstubAllGlobals()
})
const show = (value: Run): VueWrapper => (wrapper = mount(TodayResult, { ...plugins, props: { run: value } }))
const numbers = (from: VueWrapper): string[] => from.findAll('.result-numbers li').map((item) => item.text())

describe('the result of today', () => {
  it('has the numbers, the pace per kilometre and the way to the training', async () => {
    stubFetch({ 'GET /api/activities/garmin-1/detail': [200, detail] })
    const page = show(run({ activity: activity('garmin-1') }))
    await flushPromises()
    expect(page.find('.today-label').text()).toBe('Vandaag gedaan, 5 km wk 2')
    expect(page.find('h2').text()).toBe('Duurloop')
    expect(numbers(page)).toEqual(['5,04 km', '30:00 min', '5:57 /km', '150 bpm'])
    expect(page.find('.result-title').text()).toBe('Rustig en stabiel gelopen')
    expect(page.findAll('.result-bars li')).toHaveLength(5)
    expect(page.find('.today-go').attributes('href')).toBe('/analyse/auto-1')
    await page.find('.result-top button').trigger('click')
    expect(page.emitted('next')).toHaveLength(1)
  })

  it('fetches the details again when the server has them after all', async () => {
    const calls = stubFetch({ 'GET /api/activities/garmin-2/detail': [200, { activity: null, streams: null }] })
    const page = show(run({ activity: activity('garmin-2') }))
    await flushPromises()
    expect(page.find('.result-line').text()).toBe('30:00 van 31:00 gepland')
    expect(page.find('.result-bars').exists()).toBe(false)
    await page.setProps({ run: run({ activity: { ...activity('garmin-2'), updatedAt: 2 } }) })
    await flushPromises()
    expect(calls.filter((call) => call.includes('garmin-2'))).toHaveLength(2)
  })

  it('keeps the totals when fetching fails', async () => {
    stubFetch({ 'GET /api/activities/garmin-3/detail': [500, { message: 'Server Error' }] })
    const page = show(run({ activity: activity('garmin-3') }))
    await flushPromises()
    expect(page.find('.result-title').text()).toBe('Training gedaan')
    expect(numbers(page)).toHaveLength(4)
  })

  it('shows only the time of another sport without a distance', () => {
    const page = show(run({ name: 'Krachtrondje', sport: 'strength', elapsed: 4000, distance: null, avgHr: null }))
    expect(page.find('.today-label').text()).toBe('Vandaag gedaan')
    expect(numbers(page)).toEqual(['1:06:40 uur'])
    expect(page.find('.result-title').exists()).toBe(false)
  })
})

describe('what stood out', () => {
  it('is a list, and nothing at all without notes', async () => {
    stubFetch({ 'GET /api/activities/garmin-4/detail': [200, detail] })
    wrapper = mount(ResultNotes, { props: { run: run({ activity: activity('garmin-4') }) } })
    await flushPromises()
    expect(wrapper.findAll('li')).toHaveLength(1)
    await wrapper.setProps({ run: run() })
    expect(wrapper.find('section').exists()).toBe(false)
  })
})
