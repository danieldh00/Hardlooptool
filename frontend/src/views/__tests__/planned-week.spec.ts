import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import WatchLink from '@/components/WatchLink.vue'
import { isoDay } from '@/domain/app-data'
import { Store } from '@/domain/storage'

import WeekView from '../WeekView.vue'

const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
})

describe('the week planner', () => {
  it('removes the time when the field is cleared', async () => {
    const today = isoDay()
    const training = Store.trainings.put({ name: 'Rondje', items, plannedDates: [today], plannedTimes: { [today]: '09:30' } })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/week', component: { template: '<div />' } }, { path: '/:all(.*)*', component: { template: '<div />' } }] })
    // Ask for this week: on a Sunday the planner opens on the next one.
    await router.push(`/week?start=${today}`)
    const wrapper = mount(WeekView, { global: { plugins: [router] } })
    await flushPromises()
    await wrapper.find(`[name="time-${today}"]`).setValue('')
    await wrapper.find('form').trigger('submit')
    const saved = Store.trainings.get(training.id)
    expect(saved?.plannedDates).toEqual([today])
    expect(saved?.plannedTimes?.[today]).toBeUndefined()
  })
})

describe('the link to the watch', () => {
  it('is there for a run and not for another sport', () => {
    const shown = (sport?: 'swim') => mount(WatchLink, { props: { id: Store.trainings.put({ name: 'x', items, ...(sport ? { sport } : {}) }).id } }).find('a').exists()
    expect(shown()).toBe(true)
    expect(shown('swim')).toBe(false)
  })
})
