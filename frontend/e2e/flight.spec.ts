import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

/** The flight over a training. The photos are mocked away; what stays is the line, the panel and the controls. */
test('flies over a training, jumps to a moment and closes again', async ({ page }) => {
  await mockApi(page)
  await page.route(/service\.pdok\.nl|tiles\.maps\.eox\.at|amazonaws\.com|tile\.openstreetmap\.org/, (route) => route.abort())
  const activity = { id: 'strava-1', updatedAt: 1, name: 'Rondje over de hei', sport: 'Run', source: 'strava', startedAt: Date.now() - 9_000_000, distance: 5000, movingTime: 1500, elapsedTime: 1500, avgHr: 150, detail: 'ok' }
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
  const steps = Array.from({ length: 501 }, (_, i) => i)
  const streams = { t: steps.map((i) => i * 3), d: steps.map((i) => i * 10), hr: steps.map(() => 150), alt: steps.map(() => 20), ll: steps.map((i) => [52.1 + i * 0.00009, 5.3]) }
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity: {}, streams } }))

  await page.goto('/#/analyse/strava-1')
  await page.getByRole('button', { name: 'Vlieg over deze training' }).click()
  const flight = page.getByRole('dialog', { name: 'Vlucht over Rondje over de hei' })
  await expect(flight).toBeVisible()
  await flight.getByLabel('Plek in de training').fill('500')
  await expect(flight.getByText('2,50km')).toBeVisible()
  await expect(flight.getByText('12:30')).toBeVisible()
  await expect(flight.getByText('5:00 /km')).toBeVisible()
  // The five values fit next to each other, also on a phone.
  expect(await flight.locator('dl').evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(flight).toBeHidden()
})
