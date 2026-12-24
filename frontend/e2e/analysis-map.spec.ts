import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** Opening a run shows its Strava GPS track on the map by itself, with the description from Strava. */

const seconds = Array.from({ length: 1500 }, (_, i) => i)
const track = seconds.map((s): [number, number] => {
  const angle = (s / 1500) * 2 * Math.PI
  return [52.42 + 0.006 * Math.sin(angle), 5.83 + 0.01 * Math.cos(angle)]
})

for (const hasGps of [true, false]) {
  test(hasGps ? 'opens the map with the run' : 'has no map for a run without GPS', async ({ page }) => {
    const startedAt = Date.now() - 86_400_000
    const activity = { id: 'strava-1', updatedAt: 1, name: 'Avondloop', sport: 'Run', source: 'strava', startedAt, distance: 4500, movingTime: 1500, elapsedTime: 1500, detail: 'ok' }
    await mockApi(page)
    await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
    await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
    await page.route('**/api/activities/strava-1/detail', (route) =>
      route.fulfill({ json: { activity: { ...activity, description: 'Rustig rondje.\nLaatste kilometer versneld.' }, streams: { t: seconds, d: seconds.map((s) => s * 3), ll: hasGps ? track : null } } }),
    )
    await page.goto('/#/history')
    await page.getByText('Avondloop').first().waitFor()
    await page.goto('/#/analyse/strava-1')

    await expect(page.getByText('Laatste kilometer versneld.')).toBeVisible()
    await expect(page.locator('.route-map polyline')).toHaveCount(hasGps ? 1 : 0)
    // Tiles run past the edge of the map and the start marker lies on the track, both on purpose.
    const problems = (await findLayoutProblems(page)).filter((p) => !p.includes('div.route-map') && !p.includes('<polyline>'))
    expect(problems).toEqual([])
    if (hasGps) {
      const map = await page.locator('.route-map').boundingBox()
      expect((map?.x ?? 0) + (map?.width ?? Infinity), 'map inside the screen').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)
    }
  })
}
