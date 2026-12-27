import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner, stubFetch, type Routes } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests } from '@/session'

import AccountsSettings from '../AccountsSettings.vue'

const partner = { id: '0193a1c2-7d4e-7f00-8a00-000000000002', name: 'Janita', email: 'janita@example.com' }

async function submitWith(answer: Routes[string]) {
  stubFetch({ 'GET /api/me': [200, owner], 'GET /api/accounts': [200, { accounts: [{ id: owner.id, name: owner.name, email: owner.email }] }], 'POST /api/accounts': answer })
  await refreshSession()
  const wrapper = mount(AccountsSettings)
  await flushPromises()
  await wrapper.find('[name=name]').setValue('Janita')
  await wrapper.find('[name=email]').setValue('janita@example.com')
  await wrapper.find('[name=password]').setValue('een-lang-genoeg-wachtwoord')
  await wrapper.find('[name=current_password]').setValue('mijn-wachtwoord')
  await wrapper.find('form').trigger('submit')
  await flushPromises()
  return wrapper
}
const value = (wrapper: Awaited<ReturnType<typeof submitWith>>, name: string): string => wrapper.find<HTMLInputElement>(`[name=${name}]`).element.value

describe('AccountsSettings', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('creates an account, lists it and empties the form', async () => {
    const wrapper = await submitWith([201, partner])
    expect(wrapper.find('[role=status]').text()).toContain('Het account voor Janita is klaar')
    expect(wrapper.findAll('.accounts li').map((row) => row.text())).toEqual([`${owner.name}dit ben jij`, 'Janitajanita@example.com'])
    expect(value(wrapper, 'password')).toBe('')
    expect(value(wrapper, 'current_password')).toBe('')
  })

  it('shows what is wrong and keeps the input, except the own password', async () => {
    const wrapper = await submitWith([422, { message: 'Fout', errors: { current_password: ['Het wachtwoord is onjuist.'] } }])
    expect(wrapper.text()).toContain('Het wachtwoord is onjuist.')
    expect(wrapper.find('[role=status]').text()).toBe('')
    expect(value(wrapper, 'email')).toBe('janita@example.com')
    expect(value(wrapper, 'current_password')).toBe('')
  })
})
