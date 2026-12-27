import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

/** The newest sessions came in without steps (the watch did not send them): Pas goes back to the last ones that have them. */
test('Pas shows the last measured session when newer ones have no steps', async ({ page }) => {
  await mockApi(page)
  const base = { updatedAt: 1, sport: 'Run', source: 'strava', distance: 3000, movingTime: 1000, elapsedTime: 1000 }
  const recent = Array.from({ length: 10 }, (_, index) => ({ ...base, id: `strava-9${String(index)}`, name: 'Namiddagloop', startedAt: Date.UTC(2026, 10, 10 + index, 16), detail: 'ok' }))
  const measured = { ...base, id: 'strava-10', name: 'Duurloop', startedAt: Date.UTC(2021, 5, 26, 7), avgCadence: 82 }
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [...recent, measured] } }))
  const asked: string[] = []
  await page.route('**/api/activities/*/detail', (route) => {
    asked.push(new URL(route.request().url()).pathname)
    const t = Array.from({ length: 1000 }, (_, index) => index)
    return route.fulfill({ json: { activity: null, streams: { t, d: t.map((s) => s * 3), cad: t.map(() => 82) } } })
  })
  await page.goto('/#/pas')

  await expect(page.locator('.stride-main strong')).toHaveText('164')
  await expect(page.locator('.stride-outdated')).toContainText('26 jun 2021')
  await expect(page.getByRole('button', { name: 'Zo liep je toen' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Duurloop/ })).toBeHidden()
  await page.getByText('Meer over je pas').click()
  await expect(page.getByRole('button', { name: /Duurloop/ })).toBeVisible()
  expect(new Set(asked)).toEqual(new Set(['/api/activities/strava-10/detail']))
})
