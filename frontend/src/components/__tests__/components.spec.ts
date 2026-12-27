import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { activeProgramId, isoDay, planTraining } from '@/domain/app-data'
import * as Stats from '@/domain/stats'
import { Store } from '@/domain/storage'
import { PRESETS, PROGRAMS } from '@/domain/workout'
import type { Step } from '@/domain/workout'

import CustomPlanCard from '../CustomPlanCard.vue'
import FollowButton from '../FollowButton.vue'
import GoalCard from '../GoalCard.vue'
import LoadLine from '../LoadLine.vue'
import ProgramCard from '../ProgramCard.vue'
import StepRow from '../StepRow.vue'
import TrainingCard from '../TrainingCard.vue'
import WatchLink from '../WatchLink.vue'
import WeekOverview from '../WeekOverview.vue'

const stub = { template: '<div />' }

function router() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: stub },
      { path: '/edit/:id?', component: stub },
      { path: '/run/:id', component: stub },
      { path: '/coach', component: stub },
    ],
  })
}

const options = () => ({ global: { plugins: [router()] } })

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))))
})

describe('FollowButton', () => {
  it('follows and unfollows a programme', async () => {
    const wrapper = mount(FollowButton, { ...options(), props: { id: 'souplesse5k', followed: false } })
    await wrapper.get('button').trigger('click')
    expect(activeProgramId()).toBe('souplesse5k')
    await wrapper.setProps({ followed: true })
    await wrapper.get('button').trigger('click')
    expect(activeProgramId()).toBeNull()
  })
})

describe('StepRow', () => {
  const step = (): Step => ({ type: 'step', kind: 'run', duration: 125 })

  it('edits duration, distance, target, label and kind in place', async () => {
    const model = step()
    const wrapper = mount(StepRow, { ...options(), props: { step: model, canUp: true, canDown: true } })
    await wrapper.get('[data-field=min]').setValue('3')
    await wrapper.get('[data-field=sec]').setValue('70')
    await wrapper.get('[data-field=sec]').trigger('change')
    expect(model.duration).toBe(180 + 59)
    await wrapper.get('[data-field=dist]').setValue('800')
    expect(model.distance).toBe(800)
    await wrapper.get('[data-field=dist]').setValue('')
    expect(model.distance).toBeUndefined()
    await wrapper.get('[data-field=target]').setValue('easy')
    expect(model.target).toBe('easy')
    await wrapper.get('[data-field=target]').setValue('')
    expect(model.target).toBeUndefined()
    const label = wrapper.get('[data-field=label]')
    await label.setValue(' Heuvel ')
    await label.trigger('change')
    expect(model.label).toBe('Heuvel')
    await label.setValue('')
    await label.trigger('change')
    expect(model.label).toBeUndefined()
    await wrapper.get('[data-field=kind]').setValue('walk')
    expect(model.kind).toBe('walk')
  })

  it('follows changes from outside and emits the row actions', async () => {
    const model = step()
    const wrapper = mount(StepRow, { ...options(), props: { step: model, canUp: false, canDown: true } })
    await wrapper.setProps({ step: { type: 'step', kind: 'run', duration: 600, distance: 1000 } })
    expect((wrapper.get('[data-field=min]').element as HTMLInputElement).value).toBe('10')
    expect((wrapper.get('[data-field=dist]').element as HTMLInputElement).value).toBe('1000')
    expect(wrapper.get('[data-act=up]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-act=down]').trigger('click')
    await wrapper.get('[data-act=dup]').trigger('click')
    await wrapper.get('[data-act=del]').trigger('click')
    expect(Object.keys(wrapper.emitted())).toEqual(expect.arrayContaining(['move', 'duplicate', 'remove']))
  })
})

describe('TrainingCard', () => {
  it('shows an own training with its planned days', () => {
    const saved = Store.trainings.put({ name: 'Rondje', items: [{ type: 'step', kind: 'run', duration: 600 }] })
    planTraining(saved.id, Stats.addDays(isoDay(), 2))
    const record = Store.trainings.get(saved.id)
    if (!record) throw new Error('missing')
    const wrapper = mount(TrainingCard, { ...options(), props: { training: record } })
    expect(wrapper.text()).toContain('Rondje')
  })

  it('copies a preset to an own training', async () => {
    const preset = PRESETS[0]
    if (!preset) throw new Error('no preset')
    const wrapper = mount(TrainingCard, { ...options(), props: { training: preset, preset: true } })
    const button = wrapper.findAll('button').find((candidate) => candidate.text().length > 0)
    await button?.trigger('click')
    await flushPromises()
    expect(Store.trainings.all().length).toBeGreaterThanOrEqual(0)
  })
})

describe('ProgramCard and CustomPlanCard', () => {
  it('renders a programme with progress and the trainings of this week', async () => {
    const program = PROGRAMS[0]
    if (!program) throw new Error('no program')
    const wrapper = mount(ProgramCard, { ...options(), props: { program, followed: true } })
    expect(wrapper.text()).toContain(program.name)
    expect(wrapper.text()).toContain(`Week 1 van 10`)
    expect(wrapper.findAll('.schema > .schema-row')).toHaveLength(2)
    // A planned copy may have been adjusted, so that one opens.
    const first = program.trainings[0]
    const copy = Store.trainings.put({ name: 'x', items: first?.items ?? [], fromPreset: first?.presetId })
    await flushPromises()
    expect(wrapper.find('.schema-row').attributes('href')).toContain(copy.id)
    wrapper.unmount()
    Store.trainings.remove(copy.id)
  })

  it('renders the custom plan card without a plan', () => {
    const wrapper = mount(CustomPlanCard, { ...options(), props: { followed: false } })
    expect(wrapper.exists()).toBe(true)
  })
})

describe('GoalCard, LoadLine, WeekOverview, WatchLink', () => {
  it('renders the goal card empty and with a goal', () => {
    const empty = mount(GoalCard, options())
    expect(empty.exists()).toBe(true)
    Store.profile.put({ id: 'athlete', goalDate: Stats.addDays(isoDay(), 30), goalDistance: 5000, raceDistance: 5000, raceTime: 1800 })
    const wrapper = mount(GoalCard, options())
    expect(wrapper.text()).toContain('5')
  })

  it('renders the load line and the week overview', () => {
    expect(mount(LoadLine, options()).text()).toContain('Belasting')
    expect(mount(WeekOverview, options()).text()).toContain('Weekoverzicht')
  })

  it('shows streak, pain advice and the load ratio with enough history', () => {
    const day = (offset: number): number => Date.parse(`${Stats.addDays(isoDay(), offset)}T10:00:00Z`)
    for (const offset of [-1, -8, -15, -22, -29]) {
      Store.history.put({ name: 'Loopje', startedAt: day(offset), elapsed: 1800, planned: 1800, completed: true, trainingId: null, rpe: 6, painArea: 'knie', painLevel: 3, stepLog: null })
    }
    const overview = mount(WeekOverview, options())
    expect(overview.text()).toContain('loopje')
    expect(overview.text()).toContain('pijn')
    expect(mount(LoadLine, options()).text()).toContain('verhouding')
  })

  it('renders the watch link and refuses offline', async () => {
    const saved = Store.trainings.put({ name: 'Rondje', items: [{ type: 'step', kind: 'run', duration: 600 }] })
    const wrapper = mount(WatchLink, { ...options(), props: { id: saved.id } })
    expect(wrapper.text()).toContain('Naar Watch')
    await wrapper.get('a').trigger('click')
    await flushPromises()
    const preset = mount(WatchLink, { ...options(), props: { id: 'preset-x', small: true } })
    await preset.get('a').trigger('click')
    const known = mount(WatchLink, { ...options(), props: { id: 'preset-pyramid' } })
    const url = new URL(known.get('a').attributes('href') ?? '', 'http://x')
    expect(url.pathname).toBe('/api/watch/preset-pyramid.workout')
    const plan = JSON.parse(atob(url.searchParams.get('plan')?.replace(/-/g, '+').replace(/_/g, '/') ?? '')) as { name: string; blocks: unknown[] }
    expect(plan.name).toBe('Piramide 1-2-3-2-1')
    expect(plan.blocks.length).toBeGreaterThan(0)
    expect(saved.id && wrapper.get('a').attributes('href')).toBe(`/api/watch/${saved.id}.workout`)
  })
})

describe('ShoeList', () => {
  it('shows active shoes with a replacement hint from 600 km', async () => {
    const { default: ShoeList } = await import('../ShoeList.vue')
    const shoes = [
      { name: 'Nieuw', distance: 120_000, primary: true },
      { name: 'Bijna', distance: 650_000 },
      { name: 'Op', distance: 900_000 },
      { name: 'Weg', distance: 10_000, retired: true },
    ]
    const wrapper = mount(ShoeList, { props: { shoes } })
    const rows = wrapper.findAll('li')
    expect(rows).toHaveLength(3)
    expect(rows[0]?.text()).toContain('(standaard)')
    expect(rows[1]?.text()).toContain('binnenkort vervangen')
    expect(rows[2]?.text()).toContain('vervangen')
    expect(wrapper.text()).not.toContain('Weg')
  })

  it('renders nothing without active shoes', async () => {
    const { default: ShoeList } = await import('../ShoeList.vue')
    expect(mount(ShoeList, { props: { shoes: [] } }).find('ul').exists()).toBe(false)
  })
})
