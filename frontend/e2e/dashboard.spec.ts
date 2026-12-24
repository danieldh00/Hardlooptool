import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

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
  await expect(page.getByRole('heading', { name: 'Verder kijken' })).toBeInViewport()
})
