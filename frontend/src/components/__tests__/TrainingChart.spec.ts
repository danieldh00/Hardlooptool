import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import { pointAt, type Streams } from '@/domain/analysis'

import TrainingChart from '../TrainingChart.vue'

// Ten minutes at 4 m/s, the heart rate one beat up every 10 s, with a stop of a minute after 300 samples.
const t = Array.from({ length: 600 }, (_, i) => (i < 300 ? i : i + 60))
const streams: Streams = { t, d: t.map((_, i) => i * 4), hr: t.map((_, i) => (i === 200 ? null : 120 + Math.floor(i / 10))), ll: null }

describe('pointAt', () => {
  it('gives the nearest sample, also around a stop', () => {
    expect(pointAt(streams, 100.4)).toMatchObject({ index: 100, t: 100, d: 400, hr: 130, pace: 250 })
    expect(pointAt(streams, 310)?.index).toBe(299)
    expect(pointAt(streams, 350)?.index).toBe(300)
    expect(pointAt(streams, -5)?.index).toBe(0)
    expect(pointAt(streams, 9999)?.index).toBe(599)
  })
  it('looks around a missed beat', () => {
    expect(pointAt(streams, 200)?.hr).toBe(139)
  })
  it('has nothing without samples', () => {
    expect(pointAt({ t: [], d: [] }, 3)).toBeNull()
  })
})

describe('TrainingChart', () => {
  const props = { streams, bands: [], speedLabel: 'Tempo', paceText: (pace: number) => `${String(pace)} s` }

  it('reads the values at a point with the keyboard', async () => {
    const wrapper = mount(TrainingChart, { props: { ...props, at: 100 } })
    expect(wrapper.find('.tc-read').text()).toContain('130bpm')
    await wrapper.find('[role=slider]').trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('update:at')?.pop()).toEqual([659])
  })
  it('leaves the heart rate out when there is none', () => {
    const wrapper = mount(TrainingChart, { props: { ...props, streams: { ...streams, hr: null }, at: 100 } })
    expect(wrapper.text()).not.toContain('Hartslag')
    expect(wrapper.findAll('.tc-lane')).toHaveLength(1)
  })
})
