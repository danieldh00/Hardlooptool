import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import WatchLink from '@/components/WatchLink.vue'
import { refreshDay } from '@/composables/useDay'
import { isoDay } from '@/domain/app-data'
import { Store } from '@/domain/storage'

import WeekView from '../WeekView.vue'

const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]

beforeEach(() => {
  localStorage.clear()
  // A Wednesday: on a Sunday the planner opens on the week that starts tomorrow, without today.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 12) })
  refreshDay()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
})
afterEach(() => {
  vi.useRealTimers()
  refreshDay()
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

describe('the week planner before the first sync', () => {
  async function openWeek() {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:all(.*)*', component: { template: '<div />' } }] })
    await router.push(`/week?start=${isoDay()}`)
    const wrapper = mount(WeekView, { global: { plugins: [router] } })
    await flushPromises()
    const checked = () => wrapper.find<HTMLInputElement>(`[name="run-${isoDay()}"]`).element.checked
    return { wrapper, checked }
  }
  const arrive = async () => {
    Store.trainings.applyServer([{ id: 'training-1', updatedAt: 1, name: 'Rondje', items, plannedDates: [isoDay()] }])
    await flushPromises()
  }

  it('shows a planned day that comes in later', async () => {
    const { checked } = await openWeek()
    expect(checked()).toBe(false)
    await arrive()
    expect(checked()).toBe(true)
  })

  it('leaves the form alone once something was changed by hand', async () => {
    const { wrapper, checked } = await openWeek()
    await wrapper.find(`[name="time-${isoDay()}"]`).setValue('07:15')
    await arrive()
    expect(checked()).toBe(false)
  })
})

describe('the link to the watch', () => {
  it('is there for a run and not for another sport', () => {
    const shown = (sport?: 'swim') => mount(WatchLink, { props: { id: Store.trainings.put({ name: 'x', items, ...(sport ? { sport } : {}) }).id } }).find('a').exists()
    expect(shown()).toBe(true)
    expect(shown('swim')).toBe(false)
  })
})
