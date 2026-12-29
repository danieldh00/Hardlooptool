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
  await page.route('**/api/accounts', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: { id: '0193a1c2-7d4e-7f00-8a00-000000000002', name: 'Partner', email: 'partner@example.com' } })
      : route.fulfill({ json: { accounts: [{ id: owner.id, name: owner.name, email: owner.email }] } }),
  )
  await page.route('**/api/tracks*', (route) => route.fulfill({ json: { tracks: [], next: 0, more: false } }))
  await page.route('**/api/segments', (route) => route.fulfill({ json: { segments: [] } }))
  // The weather of this moment (Dashboard): a day with frost. Other weather requests are left to the tests.
  await page.route(/api\.open-meteo\.com\/v1\/forecast\?.*current=/, (route) =>
    route.fulfill({ json: { current: { temperature_2m: -2.2, apparent_temperature: -5.4, weather_code: 73, wind_speed_10m: 12, snow_depth: 0.04 } } }),
  )
  await page.route('**/api/garmin/status', (route) => route.fulfill({ json: { configured: true, expiresOn: null, daysLeft: null } }))
  await page.route('**/api/watch-app/status', (route) => route.fulfill({ json: { pairedAt: null } }))
  await page.route('**/api/garmin/days*', (route) => {
    const to = new Date()
    const day = (back: number): string => new Date(to.getTime() - back * 86_400_000).toISOString().slice(0, 10)
    const from = day(29)
    const summary: Record<string, unknown> = {}
    const sleep: Record<string, unknown> = {}
    const hrv: Record<string, unknown> = {}
    const vo2max: Record<string, unknown> = { [day(20)]: { vo2MaxPreciseValue: 47.2 }, [day(3)]: { vo2MaxPreciseValue: 48.1 } }
    for (let back = 0; back < 30; back += 1) {
      summary[day(back)] = { heartRate: { restingValue: 48 + (back % 5) }, stress: { avgLevel: 25 + (back % 9), restDurationInMillis: 31_000_000, lowStressDurationInMillis: 22_000_000, mediumStressDurationInMillis: 9_000_000, highStressDurationInMillis: 2_400_000 }, bodyBattery: { latestValue: 54, maxValue: 80 + (back % 12), minValue: 15 + (back % 7) } }
      sleep[day(back)] = { sleepTimeSeconds: 25_000 + back * 90, deepSleepSeconds: 5000, remSleepSeconds: 5400, lightSleepSeconds: 13_000, awakeSleepSeconds: 1500, averageRespirationValue: 13 + (back % 3), sleepNeed: { baseline: 480, actual: 470 }, sleepScores: { overall: { value: 70 + (back % 15) } } }
      hrv[day(back)] = { lastNightAvg: 60 + (back % 14), baseline: { balancedLow: 58, balancedUpper: 74 } }
    }
    return route.fulfill({ json: { from, to: day(0), kinds: { sleep, hrv, stress: {}, body_battery: {}, summary, vo2max } } })
  })
  const watch = { id: '0193a1c2-7d4e-7f00-8a00-0000000000aa', own: false, person: 'Partner', sport: 'run', startedAt: Date.now() - 86_400_000, seconds: 1800, distance: 4210, avgHr: 156, maxHr: 178 }
  const t = Array.from({ length: 180 }, (_, index) => index * 10)
  await page.route('**/api/people/workouts', (route) => route.fulfill({ json: { workouts: [watch] } }))
  await page.route('**/api/people/workouts/*', (route) => route.fulfill({ json: { ...watch, streams: { t, d: t.map((second) => second * 2.34), hr: t.map((second) => Math.round(150 + 18 * Math.sin(second / 90))) } } }))
  await page.route('**/api/people/feed', (route) => route.fulfill({ json: { active: true, shared: false, receiver: '0193a1c2-7d4e-7f00-8a00-0000000000b2', people: [{ id: '0193a1c2-7d4e-7f00-8a00-0000000000b1', name: 'Jij' }, { id: '0193a1c2-7d4e-7f00-8a00-0000000000b2', name: 'Partner' }], other: { name: 'Partner', shared: true, athlete: 'female', birthYear: 1986 }, senders: [], lastReceivedAt: new Date().toISOString(), lastResult: '1 training gevonden.' } }))
  return state
}
