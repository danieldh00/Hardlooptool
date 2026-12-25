import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

/** Choosing a year goal: the route is saved with the profile, and the journey opens at the right place. Tiles are mocked away. */
test('chooses a route on the globe and travels along it', async ({ page }) => {
  await mockApi(page)
  await page.route(/tiles\.maps\.eox\.at|amazonaws\.com/, (route) => route.abort())
  let saved: unknown = null
  // The app counts days in the time zone of the browser: near midnight that is already tomorrow in UTC terms.
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
  await page.route('**/api/sync', (route) => {
    const body = route.request().postDataJSON() as { profile?: { journey?: unknown }[] }
    if (body.profile?.[0]) saved = body.profile[0]
    const activity = { id: 'strava-1', updatedAt: 1, name: 'Wandeling', sport: 'Walk', source: 'strava', startedAt: Date.now() - 60_000, distance: 12_300, movingTime: 9000, elapsedTime: 9000, detail: 'none' }
    return route.fulfill({ json: { trainings: [], history: [], profile: saved ? [saved] : [], activities: [activity] } })
  })
  await page.goto('/#/jaar')

  await page.getByRole('slider', { name: 'Lengte van de route' }).fill('0.34')
  await page.getByRole('button', { name: /^Tour du Mont Blanc/ }).click()
  await page.getByRole('button', { name: 'Vanaf vandaag' }).click()
  await page.getByRole('button', { name: 'Deze route kiezen' }).click()

  await expect(page.getByRole('heading', { name: 'Tour du Mont Blanc' })).toBeVisible()
  await expect(page.locator('.journey-head strong')).toHaveText('12', { timeout: 15_000 })
  await expect(page.locator('.journey-hint')).toContainText('12,3 km verder')
  expect(saved).toMatchObject({ id: 'athlete', journey: { route: 'h124456', sports: ['walk', 'hike', 'run'] } })
  expect((saved as { journey: { start: string } }).journey.start <= day).toBe(true)

  await page.getByRole('slider', { name: 'Plek op de route' }).fill('100')
  await expect(page.locator('.journey-head strong')).toHaveText('100', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Naar mijn plek' }).click()
  await expect(page.locator('.journey-head strong')).toHaveText('12', { timeout: 15_000 })
})
