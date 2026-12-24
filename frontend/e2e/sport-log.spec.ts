import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

test('logs a walk by hand and finds it back under its sport', async ({ page }) => {
  await mockApi(page)
  const activity = { id: 'strava-1', updatedAt: 1, name: 'Duurloop', sport: 'Run', source: 'strava', startedAt: Date.now() - 172_800_000, distance: 10_000, movingTime: 3600, elapsedTime: 3600, detail: 'none' }
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
  await page.goto('/#/log/new')
  await page.getByRole('button', { name: 'Wandelen' }).click()
  await page.getByLabel('Datum').fill('2026-01-02')
  await page.getByLabel('Starttijd').fill('10:00')
  await page.getByLabel('Tijd', { exact: true }).fill('1:00:00')
  await page.getByLabel('Afstand (km)').fill('5')
  await page.getByRole('button', { name: 'Toevoegen', exact: true }).click()

  const list = page.locator('.history li')
  await expect(list).toHaveCount(2)
  await page.getByRole('button', { name: 'Wandelen', exact: true }).click()
  await expect(list).toHaveCount(1)
  await expect(list).toContainText('5 km · 12:00 /km')
})
