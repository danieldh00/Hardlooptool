import { mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { KEPT_ZOOM, tileKey } from '@/domain/kept-routes'
import { mapView, type ViewState } from '@/domain/routeplan'

import RouteMap from '../RouteMap.vue'

const points = [{ lat: 52.4, lon: 5.83 }, { lat: 52.41, lon: 5.85 }]
const route = { points, segments: [], doubled: [] }

function open(extra: Record<string, unknown> = {}, view: ViewState | null = null): VueWrapper {
  const wrapper: VueWrapper = mount(RouteMap, {
    props: { route, width: 340, height: 280, big: false, view, 'onUpdate:view': (next: ViewState | null) => wrapper.setProps({ view: next }), ...extra },
  })
  return wrapper
}
const finger = (wrapper: VueWrapper, type: string, pointerId: number, clientX: number): Promise<void> =>
  wrapper.get('.route-map').trigger(type, { pointerId, clientX, clientY: 100 })
const shownView = (wrapper: VueWrapper): ViewState | null => (wrapper.props() as { view: ViewState | null }).view

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn()
})

describe('fingers on the map', () => {
  it('zooms in by one level when two fingers move twice as far apart', async () => {
    const wrapper = open()
    await finger(wrapper, 'pointerdown', 1, 120)
    await finger(wrapper, 'pointerdown', 2, 220)
    await finger(wrapper, 'pointermove', 1, 70)
    await finger(wrapper, 'pointermove', 2, 270)
    await finger(wrapper, 'pointerup', 1, 70)
    await finger(wrapper, 'pointerup', 2, 270)
    expect(shownView(wrapper)?.zoom).toBe(mapView(points, 340, 280).zoom + 1)
  })

  it('moves with one finger and goes back to the whole route', async () => {
    const wrapper = open()
    await finger(wrapper, 'pointerdown', 1, 100)
    await finger(wrapper, 'pointermove', 1, 160)
    await finger(wrapper, 'pointerup', 1, 160)
    expect(shownView(wrapper)?.zoom).toBe(mapView(points, 340, 280).zoom)
    expect(shownView(wrapper)?.center?.lon).toBeLessThan(mapView(points, 340, 280).center.lon)
    await wrapper.get('[aria-label="Hele route"]').trigger('click')
    expect(shownView(wrapper)).toBeNull()
  })
})

describe('wheel and buttons', () => {
  it('takes one level per turn of the wheel and leaves a press on a button alone', async () => {
    const wrapper = open()
    const zoom = mapView(points, 340, 280).zoom
    const wheel = (timeStamp: number, deltaY: number): void => {
      const event = new WheelEvent('wheel', { deltaY, clientX: 170, clientY: 140, cancelable: true })
      Object.defineProperty(event, 'timeStamp', { value: timeStamp })
      wrapper.get('.route-map').element.dispatchEvent(event)
    }
    wheel(1000, -1)
    wheel(1050, -1)
    await wrapper.vm.$nextTick()
    expect(shownView(wrapper)?.zoom).toBe(zoom + 1)
    await wrapper.get('[aria-label="Uitzoomen"]').trigger('pointerdown', { pointerId: 1 })
    await wrapper.get('[aria-label="Uitzoomen"]').trigger('click')
    expect(shownView(wrapper)?.zoom).toBe(zoom)
    await finger(wrapper, 'pointermove', 1, 300)
    await finger(wrapper, 'pointerup', 1, 300)
    expect(shownView(wrapper)?.zoom).toBe(zoom)
  })
})

describe('kept map', () => {
  it('goes no closer than the kept map', () => {
    const wrapper = open({ kept: {} }, { zoom: 19, center: { lat: 52.4, lon: 5.83 } })
    expect(wrapper.get('img').attributes('src')).toContain(`/${String(KEPT_ZOOM)}/`)
  })

  it('takes over as soon as a picture from the internet fails', async () => {
    const [first] = mapView(points, 340, 280).tiles
    const kept = { [tileKey(first?.url ?? '')]: 'data:image/png;base64,AA' }
    const wrapper = open({ kept })
    expect(wrapper.text()).toContain('OpenStreetMap')
    await wrapper.get('img').trigger('error')
    expect(wrapper.text()).toContain('Kadaster')
    expect(wrapper.findAll('img').map((image) => image.attributes('src'))).toEqual(['data:image/png;base64,AA'])
  })
})
