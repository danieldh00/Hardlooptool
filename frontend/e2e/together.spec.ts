import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

/** Two people who trained at the same time: from the list to both heart rates on one clock, readable with a finger. */
test('puts two trainings of the same moment next to each other', async ({ page }) => {
  await mockApi(page)
  const startedAt = Date.now() - 86_400_000 + 60_000
  const activity = { id: 'garmin-1', updatedAt: 1, name: 'Duurloop', sport: 'Run', source: 'garmin', startedAt, distance: 6100, movingTime: 1800, elapsedTime: 1800, avgHr: 141, maxHr: 158, detail: 'ok' }
  const t = Array.from({ length: 180 }, (_, index) => index * 10)
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
  await page.route('**/api/activities/*/detail', (route) =>
    route.fulfill({ json: { activity, streams: { t, d: t.map((s) => s * 3.4), hr: t.map((s) => Math.round(140 + 12 * Math.sin(s / 120))) } } }))

  await page.goto('/#/samen')
  await page.getByText('samen getraind').waitFor()
  await page.getByRole('link', { name: /Partner/ }).click()
  await expect(page.getByRole('heading', { name: 'Samen getraind' })).toBeVisible()
  await expect(page.getByRole('row', { name: /Hartslag gemiddeld/ })).toContainText('141 bpm')
  await expect(page.getByRole('row', { name: /Hartslag gemiddeld/ })).toContainText('156 bpm')

  const chart = page.getByRole('slider', { name: 'Moment in de training' })
  await chart.click({ position: { x: 150, y: 80 } })
  await expect(chart).toHaveAttribute('aria-valuetext', /Jij \d+ bpm, Partner \d+ bpm/)
})
