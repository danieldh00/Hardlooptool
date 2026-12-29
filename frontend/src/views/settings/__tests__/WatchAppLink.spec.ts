import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubFetch, type Routes } from '@/__tests__/fake-api'

import WatchAppLink from '../WatchAppLink.vue'

async function open(routes: Routes) {
  const calls = stubFetch(routes)
  const wrapper = mount(WatchAppLink)
  await flushPromises()
  return { wrapper, calls }
}

describe('WatchAppLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('links the watch with the code it shows', async () => {
    const { wrapper } = await open({ 'GET /api/watch-app/status': [200, { pairedAt: null }], 'POST /api/watch-app/claim': [200, { pairedAt: Date.UTC(2026, 11, 29, 12) }] })
    await wrapper.find('[name=watchCode]').setValue('123 456')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Gekoppeld sinds 29 december 2026')
  })

  it('keeps the code when it is wrong', async () => {
    const { wrapper } = await open({ 'GET /api/watch-app/status': [200, { pairedAt: null }], 'POST /api/watch-app/claim': [422, { error: 'unknown_code', message: 'Deze code klopt niet.' }] })
    await wrapper.find('[name=watchCode]').setValue('123456')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find<HTMLInputElement>('[name=watchCode]').element.value).toBe('123456')
  })
})
