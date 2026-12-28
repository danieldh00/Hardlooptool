import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { askHost, answer } from '@/composables/useAsk'
import { isoDay } from '@/domain/app-data'
import * as Runner from '@/domain/runner'
import { addDays } from '@/domain/stats'
import { Store } from '@/domain/storage'

import AddRunView from '../AddRunView.vue'
import EditorView from '../EditorView.vue'
import RunView from '../RunView.vue'

const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]

async function open(component: Component, pattern: string, path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: pattern, component: { template: '<div />' } }, { path: '/:all(.*)*', component: { template: '<div />' } }] })
  await router.push(path)
  const wrapper = mount(component, { global: { plugins: [router], stubs: { SceneStage: true, SportPicker: true } } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  localStorage.clear()
  askHost.value = true
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
})

describe('starting a training while another one runs', () => {
  it('puts the running one in the history first', async () => {
    const training = Store.trainings.put({ name: 'Nieuw', items })
    const running = Runner.create({ steps: [{ kind: 'run', label: 'Hardlopen', duration: 3600 }], trainingId: 'training-old', name: 'Oud' })
    const since = Date.now() - 1_200_000
    Store.saveActiveRun({ ...running, runningSince: since, startedAt: since, marks: [[since, 0, 1]] })
    const { wrapper } = await open(RunView, '/run/:id', `/run/${training.id}`)
    answer(true)
    await flushPromises()
    await wrapper.find('[data-act=go]').trigger('click')
    expect(Store.history.all()).toMatchObject([{ name: 'Oud', trainingId: 'training-old', elapsed: 1200, completed: false }])
    expect(Store.activeRun()?.name).toBe('Nieuw')
    wrapper.unmount()
  })
})

describe('editing a training', () => {
  it('keeps the plan, the sport, the times and the recent past days', async () => {
    const today = isoDay()
    const [longAgo, yesterday, tomorrow] = [addDays(today, -80), addDays(today, -1), addDays(today, 1)]
    const training = Store.trainings.put({ name: 'Zwemmen', items, sport: 'swim', planId: 'plan-1', plannedDates: [longAgo, yesterday, tomorrow], plannedTimes: { [tomorrow]: '18:30' } })
    const { wrapper } = await open(EditorView, '/edit/:id', `/edit/${training.id}`)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(Store.trainings.get(training.id)).toMatchObject({ sport: 'swim', planId: 'plan-1', plannedDates: [yesterday, tomorrow], plannedTimes: { [tomorrow]: '18:30' } })
  })
})

describe('adding a training by hand', () => {
  it('refuses a time the server would refuse', async () => {
    const { wrapper } = await open(AddRunView, '/history/new', '/history/new')
    await wrapper.find('input[name=time]').setValue('00:00')
    await wrapper.find('input[name=elapsed]').setValue('30:00:00')
    await wrapper.find('form').trigger('submit')
    expect(Store.history.all()).toHaveLength(0)
    await wrapper.find('input[name=elapsed]').setValue('30:00')
    await wrapper.find('form').trigger('submit')
    expect(Store.history.all()).toHaveLength(1)
  })
})
