import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import AskDialog from '@/components/AskDialog.vue'
import { ask } from '@/composables/useAsk'

const page = { template: '<div />' }
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: page }, { path: '/plan', component: page }] })
const question = { title: 'Training verwijderen?', text: 'Hij gaat uit je geschiedenis.', yes: 'Verwijderen', danger: true }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ask', () => {
  it('asks in a sheet and passes on the choice', async () => {
    const wrapper = mount(AskDialog, { global: { plugins: [router] } })
    const yes = ask(question)
    await nextTick()
    expect(wrapper.text()).toContain('Hij gaat uit je geschiedenis.')
    await wrapper.get('.ask-buttons button').trigger('click')
    expect(await yes).toBe(true)
    expect(wrapper.find('[role=dialog]').exists()).toBe(false)

    const no = ask(question)
    await nextTick()
    await wrapper.get('.sheet-close').trigger('click')
    expect(await no).toBe(false)
    wrapper.unmount()
  })

  it('counts a new question or another screen as no', async () => {
    const wrapper = mount(AskDialog, { global: { plugins: [router] } })
    const first = ask(question)
    const second = ask(question)
    expect(await first).toBe(false)
    await router.push('/plan')
    expect(await second).toBe(false)
    wrapper.unmount()
  })

  it('falls back to the browser without the sheet', async () => {
    const browser = vi.fn(() => true)
    vi.stubGlobal('confirm', browser)
    expect(await ask(question)).toBe(true)
    expect(browser).toHaveBeenCalledWith('Training verwijderen? Hij gaat uit je geschiedenis.')
  })
})
