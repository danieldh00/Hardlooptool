import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { askHost, answer } from '@/composables/useAsk'
import { isoDay } from '@/domain/app-data'
import * as Runner from '@/domain/runner'
import { addDays, weekStart } from '@/domain/stats'
import { Store } from '@/domain/storage'

import AddRunView from '../AddRunView.vue'
import CoachView from '../CoachView.vue'
import EditorView from '../EditorView.vue'
import RunView from '../RunView.vue'
import WeekView from '../WeekView.vue'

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

describe('the number of repeats', () => {
  it('can be emptied before typing another one', async () => {
    const { wrapper } = await open(EditorView, '/edit/:id?', '/edit/new')
    const field = wrapper.find<HTMLInputElement>('[data-field=times]')
    // setValue also sends a change, which only comes when typing is done.
    const type = async (text: string) => {
      field.element.value = text
      await field.trigger('input')
    }
    const before = wrapper.find('.editor-shape strong').text()
    await type('')
    expect([field.element.value, wrapper.find('.editor-shape strong').text()]).toEqual(['', before])
    await type('8')
    expect(wrapper.find('.editor-shape strong').text()).toBe('30:00')
    await type('800')
    await field.trigger('change')
    expect(field.element.value).toBe('99')
    await type('')
    await field.trigger('change')
    expect(field.element.value).toBe('99')
  })
})

describe('level in the Coach', () => {
  const level = async () => {
    Store.profile.put({ id: 'athlete', raceDistance: 5000, raceTime: 1260, restHr: 50 })
    const { wrapper } = await open(CoachView, '/coach', '/coach')
    // Changed on the other phone while this screen was open.
    Store.profile.put({ id: 'athlete', raceDistance: 5000, raceTime: 1200, restHr: 48 })
    await wrapper.findAll('button').find((button) => button.text() === 'Niveau aanpassen')?.trigger('click')
    return wrapper
  }

  it('shows what is stored now and saves only what was changed', async () => {
    const wrapper = await level()
    expect(wrapper.find<HTMLInputElement>('input[name=raceTime]').element.value).toBe('20:00')
    Store.profile.put({ id: 'athlete', raceDistance: 5000, raceTime: 1190, restHr: 47 })
    await wrapper.find('input[name=maxHr]').setValue('185')
    await wrapper.find('[role=dialog] form').trigger('submit')
    expect(Store.profile.get('athlete')).toMatchObject({ raceDistance: 5000, raceTime: 1190, restHr: 47, maxHr: 185 })
  })

  it('reads digits as a time, and names a wrong time or a missing distance at the field', async () => {
    const wrapper = await level()
    const submit = () => wrapper.find('[role=dialog] form').trigger('submit')
    await wrapper.find('input[name=raceTime]').setValue('21')
    await submit()
    expect(wrapper.find('[role=dialog]').text()).toContain('Vul de tijd in als 27:30')
    await wrapper.find('input[name=raceTime]').setValue('2130')
    expect(wrapper.find('.time-read').exists() || wrapper.find('[role=dialog] .warning').exists()).toBe(true)
    await wrapper.find('select[name=raceDistance]').setValue('')
    await submit()
    expect(wrapper.find('[role=dialog]').text()).toContain('Kies de afstand')
    expect(wrapper.find('.time-read').text()).toBe('21 minuten en 30 seconden')
    await wrapper.find('select[name=raceDistance]').setValue('5000')
    await submit()
    expect(wrapper.find('[role=dialog]').exists()).toBe(false)
    expect(Store.profile.get('athlete')?.raceTime).toBe(1290)
  })
})

describe('planning two weeks', () => {
  it('keeps the choices of a week while another one is open, and saves both', async () => {
    const training = Store.trainings.put({ name: 'Rondje', items })
    const monday = addDays(weekStart(isoDay()), 7)
    const later = addDays(monday, 7)
    const { wrapper, router } = await open(WeekView, '/week', `/week?start=${monday}`)
    const pick = async (day: string) => {
      await wrapper.find(`input[name="run-${day}"]`).setValue(true)
      await wrapper.find(`select[name="training-${day}"]`).setValue(training.id)
    }
    await pick(monday)
    await router.push(`/week?start=${later}`)
    await flushPromises()
    await pick(later)
    await router.push(`/week?start=${monday}`)
    await flushPromises()
    expect(wrapper.find<HTMLInputElement>(`input[name="run-${monday}"]`).element.checked).toBe(true)
    await wrapper.find('form').trigger('submit')
    expect(Store.trainings.get(training.id)?.plannedDates).toEqual([monday, later])
  })
})

describe('adding a training by hand', () => {
  it('reads 2730 as 27:30 and refuses a bare 45', async () => {
    const { wrapper } = await open(AddRunView, '/history/new', '/history/new')
    await wrapper.find('input[name=time]').setValue('00:00')
    await wrapper.find('input[name=elapsed]').setValue('45')
    await wrapper.find('form').trigger('submit')
    expect(Store.history.all()).toHaveLength(0)
    await wrapper.find('input[name=elapsed]').setValue('2730')
    await wrapper.find('form').trigger('submit')
    expect(Store.history.all()).toMatchObject([{ elapsed: 1650 }])
  })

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
