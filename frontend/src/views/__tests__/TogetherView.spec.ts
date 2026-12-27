import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { owner, stubFetch, type Routes } from '@/__tests__/fake-api'
import { Store } from '@/domain/storage'
import { refreshSession, resetSessionForTests } from '@/session'

import WatchSettings from '../settings/WatchSettings.vue'
import TogetherDetailView from '../TogetherDetailView.vue'
import TogetherView from '../TogetherView.vue'

const START = Date.UTC(2026, 11, 28, 18)
const workout = { id: 'w1', own: false, person: 'Partner', sport: 'run', startedAt: START, seconds: 1800, distance: 4200, avgHr: 156, maxHr: 178 }
const detail = { ...workout, streams: { t: [0, 60, 120], d: [0, 140, 280], hr: [120, 150, 160] } }

async function show(component: Component, path: string, routes: Routes) {
  stubFetch(routes)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/samen/:id?', component }, { path: '/:rest(.*)', component: { template: '<i />' } }] })
  await router.push(path)
  const view = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return view
}

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetSessionForTests()
})

describe('Samen', () => {
  it('explains how it starts when nothing came in', async () => {
    const view = await show(TogetherView, '/samen', { 'GET /api/people/workouts': [200, { workouts: [] }] })
    expect(view.text()).toContain('Er is nog niets binnen')
  })

  it('says so when fetching fails', async () => {
    const view = await show(TogetherView, '/samen', { 'GET /api/people/workouts': [500, {}] })
    expect(view.find('button').text()).toBe('Opnieuw proberen')
  })

  it('puts the own training of that moment next to the one of the other', async () => {
    Store.history.put({ trainingId: null, name: 'Duurloop', startedAt: START + 60_000, elapsed: 1900, planned: 1900, distance: 6000, avgHr: 141, completed: true })
    const list = await show(TogetherView, '/samen', { 'GET /api/people/workouts': [200, { workouts: [workout] }] })
    expect(list.text()).toContain('Partner, hardlopen')
    expect(list.text()).toContain('samen getraind')
    const view = await show(TogetherDetailView, '/samen/w1', { 'GET /api/people/workouts/w1': [200, detail] })
    expect(view.find('h1').text()).toBe('Samen getraind')
    expect(view.findAll('tbody tr')[3]?.text()).toBe('Hartslag gemiddeld141 bpm156 bpm')
    expect(view.text()).not.toContain('Verwijderen')
  })

  it('shows one column without a training to compare with', async () => {
    const view = await show(TogetherDetailView, '/samen/w1', { 'GET /api/people/workouts/w1': [200, { ...detail, own: true }] })
    expect(view.find('h1').text()).toBe('Jouw training')
    expect(view.findAll('tbody tr')[0]?.findAll('td')).toHaveLength(1)
    expect(view.text()).toContain('Verwijderen')
  })

  it('judges both against their own maximum heart rate', async () => {
    const t = Array.from({ length: 361 }, (_, index) => index * 5)
    const streams = (bpm: number) => ({ t, d: t.map((second) => second * 2.5), hr: t.map(() => bpm) })
    const activity = { id: 'garmin-1', updatedAt: 1, name: 'Duurloop', sport: 'Run', source: 'garmin' as const, startedAt: START, distance: 4500, movingTime: 1800, elapsedTime: 1800, avgHr: 118 }
    Store.activities.applyServer([activity])
    Store.profile.put({ id: 'athlete', maxHr: 190 })
    const routes = (heartMax: number | null): Routes => ({ 'GET /api/people/workouts/w1': [200, { ...workout, streams: streams(150), athlete: 'female', heartMax }], 'GET /api/activities/garmin-1/detail': [200, { activity, streams: streams(118) }] })
    const view = await show(TogetherDetailView, '/samen/w1', routes(180))
    expect(view.find('.stimulus h2').text()).toBe('Jij kreeg een lichte prikkel, Partner een goede prikkel')
    const unknown = await show(TogetherDetailView, '/samen/w1', routes(null))
    expect(unknown.find('.stimulus h2').text()).toBe('Jij kreeg een lichte prikkel')
    expect(unknown.text()).toContain('Het geboortejaar van Partner is nog niet ingevuld')
  })
})

describe('Apple Watch settings', () => {
  it('shows the key once and keeps it on screen when sharing is switched on', async () => {
    const off = { active: false, shared: false, lastReceivedAt: null, lastResult: null }
    const calls = stubFetch({
      'GET /api/me': [200, owner],
      'GET /api/people/feed': [200, off],
      'POST /api/people/feed': [200, { ...off, active: true, token: 'watch_test' }],
      'PUT /api/people/feed/shared': [200, { ...off, active: true, shared: true }],
    })
    await refreshSession()
    const view = mount(WatchSettings, { global: { stubs: { RouterLink: true } } })
    await flushPromises()
    await view.findAll('button').find((button) => button.text() === 'Aanzetten')?.trigger('click')
    await flushPromises()
    expect(view.find('.watch-token code').text()).toBe('watch_test')
    await view.find('input[type=checkbox]').setValue(true)
    await flushPromises()
    expect(calls).toContain('PUT /api/people/feed/shared')
    expect(view.find('.watch-token code').text()).toBe('watch_test')
  })
})
