import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { fakeApi } from '@/__tests__/fake-api'
import { fetchAgendaWeek } from '@/api/agenda'
import { parseHr, parseKm, planningWeekStart, refOf, suggestionQueue } from '@/domain/app-data'
import { Store } from '@/domain/storage'

import LogForm from '../LogForm.vue'

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }, { path: '/progress', component: { template: '<div />' } }] })

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))))
})

describe('run data parsing', () => {
  it('parses kilometres', () => {
    expect(parseKm('5,2')).toBe(5200)
    expect(parseKm('')).toBeNull()
    expect(parseKm('0')).toBeUndefined()
    expect(parseKm('abc')).toBeUndefined()
  })

  it('parses heart rate', () => {
    expect(parseHr('148')).toBe(148)
    expect(parseHr(' ')).toBeNull()
    expect(parseHr('20')).toBeUndefined()
  })

  it('plans the coming week on Sunday, the current week otherwise', () => {
    expect(planningWeekStart('2026-12-13')).toBe('2026-12-14')
    expect(planningWeekStart('2026-12-10')).toBe('2026-12-07')
  })

  it('suggests the next trainings of a programme and references presets', () => {
    expect(suggestionQueue()[0]).toMatch(/^preset:/)
    expect(refOf({ id: 'a', fromPreset: 'x' })).toBe('preset:x')
    expect(refOf({ id: 'a' })).toBe('a')
  })
})

describe('agenda client', () => {
  it('reads a week', async () => {
    const client = fakeApi({ 'GET /api/agenda/week?start=2026-12-07': [200, { configured: true, events: [{ day: '2026-12-08', subject: 'Tandarts' }] }] })
    await expect(fetchAgendaWeek('2026-12-07', client)).resolves.toMatchObject({ configured: true })
  })
})

describe('LogForm', () => {
  function record() {
    return Store.history.put({ trainingId: null, name: 'Loopje', startedAt: Date.now(), elapsed: 1800, planned: 1800, completed: true, rpe: null, note: null, painArea: null, painLevel: null, distance: null, avgHr: null })
  }

  it('saves feeling, pain, note and data', async () => {
    const saved = record()
    const wrapper = mount(LogForm, { global: { plugins: [router] }, props: { id: saved.id, title: 'Loopdagboek' } })
    await wrapper.get('input[name=rpe][value="7"]').setValue()
    await wrapper.get('select[name=painArea]').setValue('knie')
    await wrapper.get('textarea').setValue('  warm  ')
    await wrapper.get('input[name=distance]').setValue('5,2')
    await wrapper.get('input[name=avgHr]').setValue('150')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('saved')).toHaveLength(1)
    expect(Store.history.get(saved.id)).toMatchObject({ rpe: 7, painArea: 'knie', note: 'warm', distance: 5200, avgHr: 150 })
  })

  it('refuses nonsense and unknown runs', async () => {
    const saved = record()
    const wrapper = mount(LogForm, { global: { plugins: [router] }, props: { id: saved.id, title: 'x' } })
    await wrapper.get('input[name=distance]').setValue('999')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('input[name=distance]').setValue('')
    await wrapper.get('input[name=avgHr]').setValue('5')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('saved')).toBeUndefined()
    const missing = mount(LogForm, { global: { plugins: [router] }, props: { id: 'weg', title: 'x' } })
    await missing.get('form').trigger('submit')
    expect(missing.emitted('saved')).toBeUndefined()
  })
})
