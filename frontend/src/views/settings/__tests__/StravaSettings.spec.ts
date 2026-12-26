import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests } from '@/session'

import StravaSettings from '../StravaSettings.vue'

async function textWith(status: Record<string, unknown>): Promise<string> {
  vi.stubGlobal('fetch', (input: string) => Promise.resolve(new Response(JSON.stringify(input === '/api/me' ? owner : { configured: true, connected: true, shoes: [], ...status }))))
  await refreshSession()
  const wrapper = mount(StravaSettings)
  await flushPromises()
  const text = wrapper.text()
  wrapper.unmount()
  return text
}

describe('StravaSettings', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('tells how much of the history is still missing', async () => {
    expect(await textWith({ historyDone: false, withoutDetail: 12 })).toContain('Je oude trainingen worden nog opgehaald.')
    expect(await textWith({ historyDone: true, withoutDetail: 12 })).toContain('Bij 12 daarvan ontbreken nog de details')
    expect(await textWith({ historyDone: true, withoutDetail: 0 })).toContain('Al je trainingen zijn binnen, met details.')
  })
})
