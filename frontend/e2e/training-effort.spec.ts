import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** A training shows its time per zone, its kilometres and the weather; the zones can be set by hand. */

const seconds = Array.from({ length: 2400 }, (_, i) => i)
const run = { id: 'strava-1', updatedAt: 1, name: 'Heuvelloop', sport: 'Run', source: 'strava', startedAt: Date.now() - 86_400_000, distance: 6720, movingTime: 2400, elapsedTime: 2400, avgHr: 150, detail: 'ok' }
const streams = { t: seconds, d: seconds.map((s) => s * 2.8), hr: seconds.map((s) => 125 + Math.floor(s / 40)), alt: seconds.map((s) => 30 + 20 * Math.sin(s / 200)), ll: seconds.map((s): [number, number] => [52.4 + s / 100_000, 5.8]) }

test('shows zones, kilometres and weather, and follows the own zones', async ({ page }) => {
  await mockApi(page)
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  const hours = (value: number): number[] => Array.from({ length: 24 }, () => value)
  await page.route('**/api.open-meteo.com/**', (route) => route.fulfill({ json: { hourly: { temperature_2m: hours(6), apparent_temperature: hours(3), wind_speed_10m: hours(14), precipitation: hours(0), weather_code: hours(3) } } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity: run, streams } }))
  // The server answers with what it was sent, as the real one does.
  let profile: Record<string, unknown> = { id: 'athlete', updatedAt: 1, raceDistance: 5000, raceTime: 1500, maxHr: 190, restHr: 50 }
  await page.route('**/api/sync', (route) => {
    const sent = (route.request().postDataJSON() as { profile?: Record<string, unknown>[] } | null)?.profile?.[0]
    if (sent) profile = sent
    return route.fulfill({ json: { trainings: [], history: [], profile: [profile], activities: [run] } })
  })

  await page.goto('/#/analyse/strava-1')
  await expect(page.getByText('Bewolkt, 6 graden, voelde als 3, wind 14 km/u.')).toBeVisible()
  await expect(page.locator('.zone-times.heart')).toContainText('135 tot 148 bpm')
  await expect(page.locator('.zone-times.pace li')).toHaveCount(5)
  await expect(page.locator('.km-splits tbody tr')).toHaveCount(7)
  const problems = (await findLayoutProblems(page)).filter((p) => !p.includes('div.route-map') && !p.includes('<polyline>'))
  expect(problems).toEqual([])

  await page.goto('/#/coach')
  await page.getByRole('button', { name: 'Zones aanpassen' }).click()
  await page.getByLabel('Zone 1, herstel').fill('150')
  await page.getByLabel('Zone 2, rustig').fill('140')
  await page.getByRole('dialog').getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByLabel('Zone 2, rustig').fill('160')
  await page.getByLabel('Zone 3, tempo').fill('170')
  await page.getByLabel('Zone 4, drempel').fill('180')
  await page.getByRole('dialog').getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByText('Zelf ingesteld.')).toBeVisible()
  await expect(page.locator('.hr-zones')).toContainText('151–160')

  await page.goto('/#/analyse/strava-1')
  await expect(page.locator('.zone-times.heart')).toContainText('tot 150 bpm')
})
