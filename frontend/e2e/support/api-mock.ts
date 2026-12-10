import type { Page } from '@playwright/test'

export const owner = {
  id: '0193a1c2-7d4e-7f00-8a00-000000000001',
  name: 'Daniël',
  email: 'daniel@example.com',
}

/** Who the mocked API thinks is visiting. */
export type Visitor = 'owner' | 'guest'

export interface MockState {
  visitor: Visitor
}

/** Mocks the API for a page: session check, CSRF cookie, login and logout. Tests may change `state.visitor`. */
export async function mockApi(page: Page, visitor: Visitor = 'owner'): Promise<MockState> {
  const state: MockState = { visitor }
  await page.route('**/sanctum/csrf-cookie', (route) =>
    route.fulfill({ status: 204, headers: { 'set-cookie': 'XSRF-TOKEN=e2e; Path=/' } }),
  )
  await page.route('**/api/me', (route) =>
    state.visitor === 'owner' ? route.fulfill({ json: owner }) : route.fulfill({ status: 401, json: { message: 'Unauthenticated.' } }),
  )
  await page.route('**/api/auth/login', (route) => {
    state.visitor = 'owner'
    return route.fulfill({ json: { two_factor: false } })
  })
  await page.route('**/api/auth/logout', (route) => {
    state.visitor = 'guest'
    return route.fulfill({ status: 204 })
  })
  return state
}
