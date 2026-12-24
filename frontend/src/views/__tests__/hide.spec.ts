import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { choicesFor } from '@/composables/useToday'
import { thisWeek } from '@/composables/useWeek'
import { isoDay, planTraining, saveProfile, visiblePrograms } from '@/domain/app-data'
import { Store } from '@/domain/storage'

import CoachView from '../CoachView.vue'
import HomeView from '../HomeView.vue'
import PlanView from '../PlanView.vue'

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:all(.*)*', component: { template: '<div />' } }] })
const options = { global: { plugins: [router], stubs: { TodayStage: true, ScreenScene: true } } }

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
  const training = Store.trainings.put({ name: 'Rondje', items: [{ type: 'step', kind: 'run', duration: 1800 }] })
  planTraining(training.id, isoDay())
  saveProfile({ activeProgram: 'souplesse5k' })
})

describe('switches for schemas, trainings and the Watch', () => {
  it('shows everything by default', () => {
    const home = mount(HomeView, options)
    expect(home.text()).toContain('Souplessemethode')
    expect(home.text()).toContain('Mijn trainingen')
    expect(mount(PlanView, options).text()).toContain('Naar Watch')
    expect(mount(CoachView, options).text()).toContain('Schema op maat')
  })

  it('hides schemas everywhere and keeps the followed one', async () => {
    const home = mount(HomeView, options)
    await home.findAll('.quiet')[1]?.trigger('click')
    expect(Store.settings().showSchemas).toBe(false)
    expect(home.text().toLowerCase()).not.toContain('schema')
    expect(home.text()).toContain('Mijn trainingen')
    expect(mount(CoachView, options).text()).not.toContain('Schema op maat')
    expect(mount(PlanView, options).html()).not.toContain('Schema:')
    expect(visiblePrograms()).toEqual([])
    expect(choicesFor('run').some((choice) => choice.label.includes('schema'))).toBe(false)
    expect(Store.profile.get('athlete')?.activeProgram).toBe('souplesse5k')
  })

  it('hides the list of trainings and the Watch', async () => {
    const home = mount(HomeView, options)
    await home.findAll('.quiet')[0]?.trigger('click')
    expect(home.text()).not.toContain('Mijn trainingen')
    Store.saveSettings({ showWatch: false })
    expect(mount(PlanView, options).text()).not.toContain('Watch')
  })
})

describe('thisWeek', () => {
  it('counts what is done and what is still planned', () => {
    const week = thisWeek()
    expect(week.days).toHaveLength(7)
    expect(week).toMatchObject({ count: 0, minutes: 0, ahead: 30 })
    expect(week.days.find((day) => day.today)?.state).toBe('planned')
    Store.history.put({ name: 'Rit', sport: 'ride', trainingId: null, planned: 0, startedAt: Date.now(), elapsed: 3600, distance: 25_000, completed: true })
    const after = thisWeek()
    expect(after).toMatchObject({ count: 1, minutes: 60, km: 25 })
    expect(after.days.find((day) => day.today)?.state).toBe('done')
  })
})
