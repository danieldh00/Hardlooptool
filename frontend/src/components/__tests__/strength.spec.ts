import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Store } from '@/domain/storage'
import type { HistoryRecord, StrengthSet } from '@/domain/types'

import SetEditor from '../SetEditor.vue'
import SportFilter from '../SportFilter.vue'
import SportProgress from '../SportProgress.vue'

const DAY = 86_400_000
const save = (id: string, daysAgo: number, extra: Partial<HistoryRecord>): void => {
  Store.history.put({ id, name: id, trainingId: null, startedAt: Date.now() - daysAgo * DAY, elapsed: 1800, planned: 1800, completed: true, ...extra })
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00'), toFake: ['Date'] })
})

describe('SetEditor', () => {
  const editor = (sets: StrengthSet[]) => {
    const wrapper = mount(SetEditor, { props: { modelValue: sets, 'onUpdate:modelValue': (value: StrengthSet[]) => wrapper.setProps({ modelValue: value }) } })
    return wrapper
  }

  it('groups sets per exercise, copies the last row and removes rows', async () => {
    const wrapper = editor([{ exercise: 'Squat', reps: 8, kg: 22.5 }, { exercise: 'Opdrukken', reps: 14, kg: null }])
    expect(wrapper.findAll('.set-group')).toHaveLength(2)
    await wrapper.find('.set-group .set-add').trigger('click')
    expect(wrapper.props('modelValue')).toEqual([{ exercise: 'Squat', reps: 8, kg: 22.5 }, { exercise: 'Squat', reps: 8, kg: 22.5 }, { exercise: 'Opdrukken', reps: 14, kg: null }])
    await wrapper.find('[aria-label="Set 1 van Opdrukken verwijderen"]').trigger('click')
    expect(wrapper.findAll('.set-group')).toHaveLength(1)
  })

  it('starts a known exercise with the last set and leaves out rows without repetitions', async () => {
    save('kracht', 3, { sport: 'strength', sets: [{ exercise: 'Squat', reps: 10, kg: 40 }] })
    const wrapper = editor([])
    await wrapper.find('.set-editor > .set-add').trigger('click')
    expect(wrapper.props('modelValue')).toEqual([])
    const name = wrapper.find('[aria-label="Oefening"]')
    await name.setValue('squat')
    await name.trigger('change')
    expect(wrapper.props('modelValue')).toEqual([{ exercise: 'squat', reps: 10, kg: 40 }])
    await wrapper.find('[aria-label$="herhalingen"]').setValue('veel')
    expect(wrapper.props('modelValue')).toEqual([])
  })
})

describe('SportFilter', () => {
  it('shows nothing for one sport, and switches between more', async () => {
    expect(mount(SportFilter, { props: { sports: ['run'], modelValue: null } }).find('button').exists()).toBe(false)
    const wrapper = mount(SportFilter, { props: { sports: ['run', 'ride'], all: true, modelValue: 'run' } })
    for (const button of wrapper.findAll('button')) await button.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[null], ['run'], ['ride']])
  })
})

describe('SportProgress', () => {
  it('compares rides with last year and shows the bests', () => {
    save('Rondje dijk', 5, { sport: 'ride', distance: 40_000, elapsed: 6000 })
    save('Vorig jaar', 370, { sport: 'ride', distance: 20_000, elapsed: 3600 })
    const text = mount(SportProgress, { props: { sport: 'ride' } }).text()
    expect(text).toContain('100% meer dan vorig jaar')
    expect(text).toContain('Dit jaar samen 40 km')
    expect(text).toMatch(/Verste\s*40 km/)
    expect(text).toContain('Rondje dijk')
  })

  it('shows every exercise and lets you pick one', async () => {
    save('een', 40, { sport: 'strength', sets: [{ exercise: 'Squat', reps: 10, kg: 40 }, { exercise: 'Opdrukken', reps: 12, kg: null }] })
    save('twee', 2, { sport: 'strength', sets: [{ exercise: 'Squat', reps: 8, kg: 50 }] })
    const wrapper = mount(SportProgress, { props: { sport: 'strength' } })
    expect(wrapper.text()).toContain('Beste set: 8 x 50 kg')
    expect(wrapper.text()).toContain('één keer kunt tillen')
    await wrapper.findAll('.lifts button')[1]?.trigger('click')
    expect(wrapper.text()).toContain('Opdrukken per maand')
    expect(wrapper.text()).toContain('Laatste keer: 12 keer')
  })

  it('explains how to start without sets', () => {
    expect(mount(SportProgress, { props: { sport: 'strength' } }).text()).toContain('Nog geen sets')
  })
})
