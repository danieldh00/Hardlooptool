import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import ChoiceRow from '../ChoiceRow.vue'
import SlideChart from '../SlideChart.vue'

const props = {
  length: 11,
  at: 5,
  label: 'Dag',
  spoken: (index: number) => `dag ${String(index)}`,
  ticks: [{ at: 0, text: 'begin' }, { at: 5, text: 'midden' }, { at: 10, text: 'eind' }],
  lines: [
    { name: 'a', color: 'red', values: Array.from({ length: 11 }, (_, i) => i), dashedFrom: 6, strong: true },
    { name: 'b', color: 'blue', values: [0, 1, 2] },
  ],
}

describe('SlideChart', () => {
  it('draws what is still to come as a separate dashed line', () => {
    const paths = mount(SlideChart, { props }).findAll('path')
    expect(paths.map((path) => [path.attributes('stroke'), path.attributes('stroke-dasharray') ?? ''])).toEqual([['red', ''], ['red', '3 5'], ['blue', '']])
  })
  it('moves with the keyboard and stops at both ends', async () => {
    const wrapper = mount(SlideChart, { props: { ...props, mark: 5 } })
    const slider = wrapper.find('[role=slider]')
    expect(slider.attributes('aria-valuetext')).toBe('dag 5')
    for (const key of ['ArrowRight', 'Home', 'PageUp', 'End', 'a']) await slider.trigger('keydown', { key })
    expect(wrapper.emitted('update:at')).toEqual([[6], [0], [7], [10]])
    expect(wrapper.find('.mark').attributes('style')).toContain('50%')
  })
  it('follows the finger while it is down, also past the edge', () => {
    const wrapper = mount(SlideChart, { props })
    const plot = wrapper.find<HTMLElement>('.plot')
    plot.element.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect
    plot.element.setPointerCapture = () => undefined
    const fire = (type: string, clientX: number, pointerType = 'touch') => plot.element.dispatchEvent(Object.assign(new MouseEvent(type, { clientX }), { pointerId: 1, pointerType }))
    fire('pointermove', 120)
    fire('pointerdown', 140)
    fire('pointermove', 900)
    fire('pointerup', 900)
    fire('pointermove', 120)
    fire('pointermove', 120, 'mouse')
    expect(wrapper.emitted('update:at')).toEqual([[2], [10], [1]])
  })
})

describe('ChoiceRow', () => {
  it('marks the choice and passes on another', async () => {
    const wrapper = mount(ChoiceRow, { props: { modelValue: 'a', label: 'Keuze', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] } })
    expect(wrapper.findAll('button').map((button) => button.attributes('aria-pressed'))).toEqual(['true', 'false'])
    await wrapper.findAll('button')[1]?.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['b']])
  })
})
