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
    const activity = { id: 'strava-1', updatedAt: 1, name: 'Avondloop', sport: hasGps ? 'Ride' : 'Run', source: 'strava', startedAt, distance: 4500, movingTime: 1500, elapsedTime: 1500, detail: 'ok' }
    await mockApi(page)
    await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
    await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
    await page.route('**/api/activities/strava-1/detail', (route) =>
      route.fulfill({ json: { activity: { ...activity, description: 'Rustig rondje.\nLaatste kilometer versneld.' }, streams: { t: seconds, d: seconds.map((s) => s * 3), ll: hasGps ? track : null } } }),
    )
    await page.goto('/#/history')
    await page.getByText('Avondloop').first().waitFor()
    // One tap anywhere on the row opens the training.
    await page.locator('.history li').first().click({ position: { x: 12, y: 12 } })
    await expect(page).toHaveURL(/\/analyse\/strava-1/)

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

test('returns to the same spot in the history', async ({ page }) => {
  const activities = Array.from({ length: 40 }, (_, i) => ({ id: `strava-${String(i)}`, updatedAt: 1, name: `Rit ${String(i)}`, sport: 'Ride', source: 'strava', startedAt: Date.now() - i * 86_400_000, distance: 20_000, movingTime: 3000, elapsedTime: 3000, detail: 'none' }))
  await mockApi(page)
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity: activities[30], streams: null } }))
  await page.goto('/#/history')
  const row = page.locator('.history li').nth(30)
  await row.click()
  const title = page.getByRole('heading', { name: 'Rit 30' })
  await expect(title).toBeInViewport()
  await page.locator('#app').getByRole('link', { name: 'Trainingen' }).first().click()
  await expect(row).toBeInViewport()
})

test('a personal record opens the training it was run in, and back returns to the records', async ({ page }) => {
  const run = (id: string, name: string, days: number, distance: number, seconds: number) => ({ id, updatedAt: 1, name, sport: 'Run', source: 'strava', startedAt: Date.now() - days * 86_400_000, distance, movingTime: seconds, elapsedTime: seconds, detail: 'none' })
  const activities = [run('strava-1', 'Vijf kilometer', 3, 5000, 1500), run('strava-2', 'Marathon om de stad', 40, 42_300, 15_600)]
  await mockApi(page)
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity: activities[1], streams: null } }))
  await page.goto('/#/progress')
  const row = page.locator('.records li').filter({ has: page.getByRole('link', { name: /^Marathon:/ }) })
  await row.scrollIntoViewIfNeeded()
  // Anywhere on the row, not only on the name.
  await row.click()
  await expect(page).toHaveURL(/\/analyse\/strava-2/)
  await expect(page.getByRole('heading', { name: 'Marathon om de stad' })).toBeVisible()
  await page.getByRole('link', { name: 'Progressie' }).first().click()
  await expect(row).toBeInViewport()
})

test('a long training name to link stays inside the screen', async ({ page }) => {
  const activity = { id: 'strava-1', updatedAt: 1, name: 'Marathon om de stad', sport: 'Run', source: 'strava', startedAt: Date.now() - 86_400_000, distance: 42_300, movingTime: 15_600, elapsedTime: 15_600, detail: 'ok' }
  await mockApi(page)
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [{ id: 'athlete', updatedAt: 1, activeProgram: 'souplesse5k' }], activities: [activity] } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity, streams: { t: seconds, d: seconds.map((s) => s * 3), ll: null } } }))
  await page.goto('/#/analyse/strava-1')
  const choice = page.getByRole('combobox', { name: /^Training/ })
  await expect(choice).toBeVisible()
  const long = await choice.locator('option').evaluateAll((options) => (options as HTMLOptionElement[]).sort((a, b) => b.text.length - a.text.length)[0]?.value ?? '')
  await choice.selectOption(long)
  await expect(page.getByRole('button', { name: 'Koppelen en afvinken' })).toBeVisible()
  expect(await findLayoutProblems(page)).toEqual([])
})

test('slide over the chart to read the heart rate there, with the place on the map', async ({ page }) => {
  const activity = { id: 'strava-1', updatedAt: 1, name: 'Avondloop', sport: 'Run', source: 'strava', startedAt: Date.now() - 86_400_000, distance: 41_972, movingTime: 14_990, elapsedTime: 14_990, detail: 'ok' }
  // As long as a marathon: the widest numbers that have to fit.
  const hr = seconds.map((s) => Math.round(120 + s / 25 + 8 * Math.sin(s / 60)))
  await mockApi(page)
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities: [activity] } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity, streams: { t: seconds.map((s) => s * 10), d: seconds.map((s) => s * 28 + 300 * Math.sin(s / 90)), hr, ll: track } } }))
  await page.goto('/#/analyse/strava-1')
  const plot = page.getByRole('slider', { name: 'Punt in de training' })
  await plot.scrollIntoViewIfNeeded()
  await expect(page.locator('.route-mark')).toHaveCount(0)
  await plot.evaluate((el) => { el.scrollIntoView({ block: 'center' }) })
  const box = await plot.boundingBox()
  if (!box) throw new Error('no chart')
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const read = page.locator('.tc-read')
  await expect(read).toContainText('2:04:50')
  await expect(read.locator('.heart dd')).toHaveText(`${String(hr[749])}bpm`)
  await expect(page.locator('.route-mark')).toHaveCount(1)
  const problems = (await findLayoutProblems(page)).filter((p) => !p.includes('div.route-map') && !p.includes('<polyline>'))
  expect(problems).toEqual([])
})
