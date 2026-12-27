import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

test('dashboard: the athlete is tired after a heavy week and dresses for the frost', async ({ page }) => {
  await mockApi(page)
  await page.addInitScript(() => { localStorage.setItem('hl:settings', JSON.stringify({ weatherPlace: { name: 'Zwolle', lat: 52.51, lon: 6.09 } })) })
  const run = (back: number, minutes: number): Record<string, unknown> => ({ id: `strava-${String(back)}`, updatedAt: 1, name: 'Duurloop', sport: 'Run', source: 'strava', startedAt: Date.now() - back * 86_400_000 - 3_600_000, distance: minutes * 170, movingTime: minutes * 60, elapsedTime: minutes * 60, detail: 'none' })
  const activities = [...[0, 1, 2, 3, 4].map((back) => run(back, 90)), ...Array.from({ length: 25 }, (_, index) => run(6 + index * 3, 45))]
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities } }))
  await page.goto('/#/dashboard')
  await expect(page.getByRole('heading', { name: 'Neem een rustdag' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Je atleet is moe en wandelt. Het voelt als min 5 graden: handschoenen en lange tight.')).toBeVisible()
  await expect(page.getByRole('img', { name: /^Draaibare wandelaar/ })).toBeVisible()
})

test('dashboard: tap a muscle for its load, and scroll past the body', async ({ page }) => {
  await mockApi(page)
  const activity = { id: 'strava-1', updatedAt: 1, name: 'Duurloop', sport: 'Run', source: 'strava', startedAt: Date.now() - 7_200_000, distance: 10_000, movingTime: 3600, elapsedTime: 3600, detail: 'none' }
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
  await page.goto('/#/dashboard')
  const calves = page.getByRole('button', { name: /kuiten/ })
  await expect(calves).toHaveCSS('opacity', '1', { timeout: 20_000 })
  await calves.click()
  await expect(calves).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/^Kuiten: \d+% belast\./)).toBeVisible()

  await page.mouse.move(180, 300)
  await page.mouse.wheel(0, 5000)
  await expect(page.getByRole('link', { name: 'Alle trainingen' })).toBeInViewport()
})
