import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** What only a Garmin watch measures: load, power and running form with a training, and the power on the chart. */
test('shows power, load and running form of a training', async ({ page }) => {
  const t = Array.from({ length: 360 }, (_, i) => i * 5)
  const activity = {
    id: 'garmin-1', updatedAt: 1, name: 'Duurloop', sport: 'Run', source: 'garmin', startedAt: Date.now() - 86_400_000, distance: 5400, movingTime: 1800, elapsedTime: 1800, avgHr: 148, maxHr: 166, avgCadence: 84, detail: 'ok',
    metrics: { trainingLoad: 143, aerobicEffect: 3.1, anaerobicEffect: 0.4, effectLabel: 'AEROBIC_BASE', power: 262, maxPower: 410, strideLength: 108, groundContact: 249, verticalOscillation: 9.1, verticalRatio: 8.4, batteryChange: -18 },
  }
  const streams = { t, d: t.map((s) => s * 3), hr: t.map((s) => Math.round(140 + s / 90)), cad: t.map(() => 84), pw: t.map((s) => Math.round(260 + 25 * Math.sin(s / 70))), ll: null }
  await mockApi(page)
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity, streams } }))
  await page.goto('/#/analyse/garmin-1')

  await expect(page.getByText('Rustig: goed voor je basis.')).toBeVisible()
  await expect(page.locator('.records li', { hasText: 'Vermogen' })).toContainText('262 W')
  await expect(page.locator('.records li', { hasText: 'Voet op de grond' })).toContainText('249 ms')
  const plot = page.getByRole('slider', { name: 'Punt in de training' })
  await plot.focus()
  await page.keyboard.press('PageDown')
  await expect(page.locator('.tc-extra')).toContainText('168')
  await expect(page.locator('.tc-extra')).toContainText(/\d{3} W/)
  expect((await findLayoutProblems(page)).filter((problem) => !problem.includes('<polyline>'))).toEqual([])
})
