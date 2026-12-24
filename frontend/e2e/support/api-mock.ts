import type { Page } from '@playwright/test'

export const owner = {
  id: '0193a1c2-7d4e-7f00-8a00-000000000001',
  name: 'Daniël',
  email: 'daniel@example.com',
  athlete: 'male',
  heightCm: 175,
  inseamCm: null,
  birthYear: null,
  weightKg: null,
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
  await page.route('**/api/garmin/status', (route) => route.fulfill({ json: { configured: true, expiresOn: null, daysLeft: null } }))
  await page.route('**/api/garmin/days*', (route) => {
    const to = new Date()
    const day = (back: number): string => new Date(to.getTime() - back * 86_400_000).toISOString().slice(0, 10)
    const from = day(29)
    const summary: Record<string, unknown> = {}
    const sleep: Record<string, unknown> = {}
    const hrv: Record<string, unknown> = {}
    for (let back = 0; back < 30; back += 1) {
      summary[day(back)] = { heartRate: { restingValue: 48 + (back % 5) }, stress: { avgLevel: 25 + (back % 9) }, bodyBattery: { maxValue: 80 + (back % 12), minValue: 15 + (back % 7) } }
      sleep[day(back)] = { sleepTimeSeconds: 25_000 + back * 90, deepSleepSeconds: 5000, remSleepSeconds: 5400, lightSleepSeconds: 13_000, awakeSleepSeconds: 1500, sleepScores: { overall: { value: 70 + (back % 15) } } }
      hrv[day(back)] = { lastNightAvg: 60 + (back % 14), baseline: { balancedLow: 58, balancedUpper: 74 } }
    }
    return route.fulfill({ json: { from, to: day(0), kinds: { sleep, hrv, stress: {}, body_battery: {}, summary } } })
  })
  return state
}
