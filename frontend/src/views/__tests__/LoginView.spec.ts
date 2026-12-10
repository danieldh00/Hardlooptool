import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { owner, stubFetch, type Routes } from '@/__tests__/fake-api'
import { resetSessionForTests } from '@/session'

import LoginView from '../LoginView.vue'

const stub = { template: '<div />' }

async function mountAt(path: string, routes: Routes) {
  stubFetch(routes)
  const original = globalThis.fetch
  const fetchStub = vi.fn<typeof fetch>((input, init) => original(input, init))
  vi.stubGlobal('fetch', fetchStub)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: stub },
      { path: '/plan', name: 'plan', component: stub },
      { path: '/login', name: 'login', component: LoginView },
    ],
  })
  await router.push(path)
  const wrapper = mount(LoginView, { global: { plugins: [router] }, attachTo: document.body })
  return { router, wrapper, fetchStub }
}

async function signIn(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('#email').setValue('daniel@example.com')
  await wrapper.get('#password').setValue('een lang wachtwoord')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

describe('LoginView', () => {
  beforeEach(() => {
    resetSessionForTests()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('signs in and returns to the requested page', async () => {
    const { router, wrapper } = await mountAt('/login?terug=/plan', {
      'POST /api/auth/login': [200, { two_factor: false }],
      'GET /api/me': [200, owner],
    })
    await signIn(wrapper)
    expect(router.currentRoute.value.fullPath).toBe('/plan')
  })

  it('goes home when the return path is not a safe relative path', async () => {
    const { router, wrapper } = await mountAt('/login?terug=https://evil.example', {
      'POST /api/auth/login': [200, { two_factor: false }],
      'GET /api/me': [200, owner],
    })
    await signIn(wrapper)
    expect(router.currentRoute.value.fullPath).toBe('/')
  })

  it('sends the choice "Ingelogd blijven" along with the password', async () => {
    const { wrapper, fetchStub } = await mountAt('/login', {
      'POST /api/auth/login': [200, { two_factor: false }],
      'GET /api/me': [200, owner],
    })
    await wrapper.get('input[type=checkbox]').setValue(true)
    await signIn(wrapper)
    const call = fetchStub.mock.calls.find(([input]) => typeof input === 'string' && input.endsWith('/api/auth/login'))
    const body = call?.[1]?.body
    expect(typeof body === 'string' ? (JSON.parse(body) as unknown) : null).toMatchObject({ remember: true })
  })

  it('shows the server message on wrong credentials and clears the password', async () => {
    const { wrapper } = await mountAt('/login', {
      'POST /api/auth/login': [422, { message: 'Onjuiste gegevens.', errors: { email: ['Onjuiste gegevens.'] } }],
    })
    await signIn(wrapper)
    expect(wrapper.text()).toContain('Onjuiste gegevens.')
    expect((wrapper.get('#password').element as HTMLInputElement).value).toBe('')
  })
})
