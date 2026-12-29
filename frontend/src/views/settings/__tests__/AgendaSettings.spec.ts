import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner, routeFetcher, type Routes } from '@/__tests__/fake-api'
import { toast } from '@/composables/useAppState'
import { refreshSession, resetSessionForTests } from '@/session'

import AgendaSettings from '../AgendaSettings.vue'

const setup = { id: 'x', verificationUri: 'https://microsoft.com/devicelogin', userCode: 'ABC', expiresIn: 60, interval: 5 }

/** Starts the setup; every item of `polls` is one answer to the check, null is a request that got lost. */
async function runSetup(polls: ({ status: string; message?: string } | null)[]) {
  let linked = false
  const calls: string[] = []
  document.cookie = 'XSRF-TOKEN=test'
  const answer: typeof fetch = (input, init) => {
    const routes: Routes = { 'GET /api/me': [200, owner], 'GET /api/agenda/status': [200, { configured: linked, mailbox: 'a@example.test' }], 'POST /api/agenda/setup': [200, setup], 'POST /api/agenda/setup/x/cancel': [200, {}] }
    if (typeof input === 'string' && input.endsWith('/poll')) {
      const poll = polls.shift() ?? null
      // The lost answer was the good one.
      if (poll === null) {
        linked = true
        return Promise.reject(new TypeError('network'))
      }
      routes['POST /api/agenda/setup/x/poll'] = [200, poll]
    }
    return routeFetcher(routes, calls)(input, init)
  }
  vi.stubGlobal('fetch', answer)
  await refreshSession()
  const wrapper = mount(AgendaSettings)
  await flushPromises()
  vi.useFakeTimers()
  await wrapper.find('form.graph-auto').trigger('submit')
  for (let round = polls.length + 1; round > 0; round -= 1) await vi.advanceTimersByTimeAsync(5000)
  return { wrapper, calls }
}

describe('linking the shared calendar', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows why Microsoft refused the sign-in', async () => {
    const { wrapper } = await runSetup([{ status: 'pending' }, { status: 'denied', message: 'De inlog is geweigerd.' }])
    expect(wrapper.find('.graph-state').text()).toBe('De inlog is geweigerd.')
    wrapper.unmount()
  })

  it('goes on after a lost request and sees that the calendar is linked', async () => {
    const { wrapper, calls } = await runSetup([null, { status: 'expired', message: 'De inlogsessie bestaat niet meer.' }])
    expect(calls).not.toContain('POST /api/agenda/setup/x/cancel')
    expect(toast.text.value).toBe('Agenda gekoppeld')
    expect(wrapper.text()).toContain('Gekoppeld met')
    wrapper.unmount()
  })
})
