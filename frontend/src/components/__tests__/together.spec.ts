import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { saveFile } from '@/composables/saveFile'

import TogetherChart from '../TogetherChart.vue'
import TogetherRepeats from '../TogetherRepeats.vue'

const people = [
  { name: 'Jij', points: [{ t: 0, hr: 100 }, { t: 100, hr: 140 }] },
  { name: 'Partner', points: [{ t: 0, hr: 120 }, { t: 50, hr: 160 }] },
]

function chart(at: number, quiet = false) {
  const view = mount(TogetherChart, { props: { people, end: 100, at, quiet } })
  const plot = view.find<HTMLElement>('[role=slider]')
  plot.element.getBoundingClientRect = () => ({ left: 10, width: 200 }) as DOMRect
  plot.element.setPointerCapture = vi.fn()
  const moments = (): number[] => (view.emitted<[number]>('update:at') ?? []).map(([value]) => value)
  return { view, plot, moments }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('TogetherChart', () => {
  it('reads both heart rates at the chosen moment, and says when there is none', () => {
    const { view, plot } = chart(100)
    expect(view.findAll('dd').map((cell) => cell.text())).toEqual(['140bpm', '–', '1:40'])
    expect(plot.attributes('aria-valuetext')).toBe('Jij 140 bpm, Partner geen hartslag')
    expect(chart(0, true).view.find('dl').exists()).toBe(false)
  })

  it('follows a finger only while it is down, and stays within the training', async () => {
    const { plot, moments } = chart(0)
    await plot.trigger('pointermove', { clientX: 60, pointerType: 'touch' })
    expect(moments()).toEqual([])
    await plot.trigger('pointerdown', { clientX: 60, pointerId: 1 })
    await plot.trigger('pointermove', { clientX: 500, pointerType: 'touch' })
    await plot.trigger('pointerup')
    await plot.trigger('pointermove', { clientX: 110, pointerType: 'touch' })
    expect(moments()).toEqual([25, 100])
    await plot.trigger('pointermove', { clientX: 110, pointerType: 'mouse' })
    expect(moments()).toEqual([25, 100, 50])
  })

  it('moves with the keyboard and leaves other keys alone', async () => {
    const { plot, moments } = chart(50)
    for (const key of ['ArrowLeft', 'PageUp', 'Home', 'End', 'a']) await plot.trigger('keydown', { key })
    expect(moments()).toHaveLength(4)
    expect(moments()[0]).toBe(49)
    expect(moments().slice(-2)).toEqual([0, 100])
  })
})

describe('TogetherRepeats', () => {
  it('shows peak and recovery of both and jumps to that moment', async () => {
    const view = mount(TogetherRepeats, {
      props: { names: ['Jij', 'Partner'], repeats: [{ start: 610, people: [{ peak: 170, drop: 40 }, { peak: null, drop: null }] }] },
    })
    expect(view.findAll('td').map((cell) => cell.text())).toEqual(['170zakte 40', '–'])
    await view.find('button').trigger('click')
    expect(view.emitted('pick')).toEqual([[610]])
  })
})

describe('saveFile', () => {
  it('offers the file under its own name and frees the memory afterwards', () => {
    vi.useFakeTimers()
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: revoke })
    let saved = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved = this.download })
    saveFile(new File(['x'], 'training.gpx'))
    expect(saved).toBe('training.gpx')
    expect(document.querySelector('a[download]')).toBeNull()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:test')
  })
})
