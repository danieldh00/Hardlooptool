import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import TrainingChart from '@/components/TrainingChart.vue'
import WatchMetrics from '@/components/WatchMetrics.vue'
import type { Activity } from '@/domain/types'
import { formRows, loadRows } from '@/domain/watch-metrics'

const ride: Activity = { id: 'garmin-1', updatedAt: 1, name: 'Rondje', sport: 'Ride', startedAt: 1, distance: 9000, movingTime: 1800, elapsedTime: 1800, avgCadence: 84 }
const t = Array.from({ length: 60 }, (_, index) => index * 10)
const d = t.map((second) => second * 3)

function chart(streams: Record<string, (number | null)[]>, onFoot: boolean) {
  return mount(TrainingChart, { props: { streams: { t, d, ...streams }, bands: [], speedLabel: 'Tempo', paceText: String, onFoot, at: 100 } })
}

describe('WatchMetrics', () => {
  it('shows the effect and only the lists with values', () => {
    const view = mount(WatchMetrics, { props: { activity: { ...ride, metrics: { effectLabel: 'TEMPO', trainingLoad: 90 } } } })
    expect(view.text()).toContain('Een vlotte training op tempo.')
    expect(view.text()).toContain('90')
    expect(view.text()).not.toContain('Vermogen en pas')
    expect(mount(WatchMetrics, { props: { activity: ride } }).findAll('li')).toHaveLength(0)
  })

  it('leaves out steps on a bike and hints that need a second value', () => {
    expect(formRows({ ...ride, metrics: { power: 180, verticalOscillation: 9 } })).toEqual([{ label: 'Vermogen', value: '180 W' }, { label: 'Op en neer', value: '9 cm', hint: 'Per stap.' }])
    expect(loadRows({ ...ride, metrics: { anaerobicEffect: 1.2, batteryChange: 5 } }).map((row) => row.value)).toEqual(['1,2', '+5'])
  })
})

describe('TrainingChart', () => {
  it('draws the power and reads it with the steps of both feet', () => {
    const view = chart({ pw: t.map((_, index) => 200 + index), cad: t.map(() => 84) }, true)
    expect(view.find('.tc-power').exists()).toBe(true)
    expect(view.find('.tc-extra').text()).toMatch(/Vermogen\s*210 W/)
    expect(view.find('.tc-extra').text()).toContain('168')
    expect(view.find('[role=slider]').attributes('aria-valuetext')).toContain('Vermogen 210 W')
  })

  it('shows a dash where nothing was measured', () => {
    const view = chart({ pw: t.map((second) => (second < 300 ? null : 250)), cad: t.map((second) => (second < 300 ? null : 84)) }, true)
    expect(view.find('.tc-extra').text()).not.toMatch(/\d/)
  })

  it('has no extra values without power, or for the pedals of a bike', () => {
    const view = chart({ cad: t.map(() => 84) }, false)
    expect(view.find('.tc-power').exists()).toBe(false)
    expect(view.find('.tc-extra').exists()).toBe(false)
  })
})
