import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner, stubFetch } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests } from '@/session'

import SendToWatch from '../SendToWatch.vue'

const points = [{ lat: 52.1, lon: 5.1 }, { lat: 52.2, lon: 5.2 }]

async function open(pairedAt: number | null) {
  const calls = stubFetch({ 'GET /api/me': [200, owner], 'GET /api/watch-app/status': [200, { pairedAt }], 'POST /api/watch-app/routes': [200, { pairedAt }] })
  await refreshSession()
  const wrapper = mount(SendToWatch, { props: { name: 'Rondje 5 km', points } })
  await flushPromises()
  return { wrapper, calls }
}

describe('SendToWatch', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is not there without a linked watch', async () => {
    const { wrapper } = await open(null)
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('sends the route once, and another one again', async () => {
    const { wrapper, calls } = await open(1)
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(calls).toContain('POST /api/watch-app/routes')
    expect(wrapper.find('button').attributes('disabled')).toBeDefined()
    await wrapper.setProps({ points: [...points] })
    expect(wrapper.find('button').attributes('disabled')).toBeUndefined()
  })
})
