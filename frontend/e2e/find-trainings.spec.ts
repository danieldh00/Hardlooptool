import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** Past trainings: the last ones on Vandaag, all of them one tap away in the tab bar, and to find by word or year. */
test('finds a training from years ago', async ({ page }) => {
  const activities = Array.from({ length: 160 }, (_, i) => ({ id: `strava-${String(i)}`, updatedAt: 1, name: i === 150 ? 'Zevenheuvelenloop' : 'Avondloop', sport: i % 4 ? 'Run' : 'Ride', source: 'strava', startedAt: Date.now() - i * 5 * 86_400_000, distance: 8000 + i * 10, movingTime: 2700, elapsedTime: 2700, detail: 'none' }))
  await mockApi(page)
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity: activities[150], streams: null } }))

  await page.goto('/#/')
  await expect(page.locator('.recent .history li')).toHaveCount(3)
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Trainingen' }).click()
  await expect(page.locator('.history li')).toHaveCount(50)
  await page.getByRole('button', { name: 'Toon oudere trainingen' }).click()
  await expect(page.locator('.history li')).toHaveCount(150)

  await page.getByRole('searchbox', { name: 'Zoek een training' }).fill('zevenheuvelen')
  await expect(page.locator('.lead')).toHaveText('1 gevonden')
  expect(await findLayoutProblems(page)).toEqual([])
  await page.locator('.history li').click()
  await expect(page.getByRole('heading', { name: 'Zevenheuvelenloop' })).toBeVisible()
  await page.locator('#app').getByRole('link', { name: 'Trainingen' }).first().click()
  await expect(page.getByRole('searchbox')).toHaveValue('zevenheuvelen')

  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Plan' }).click()
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Trainingen' }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('')
})
