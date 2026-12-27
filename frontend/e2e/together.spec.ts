import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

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

/** A duo training: both runners in the picture, with the verdict for both and every fast part. */
test('shows both runners of a duo training at every moment', async ({ page }) => {
  await mockApi(page)
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  const startedAt = Date.now() - 86_400_000
  const step = (kind: string, duration: number, label: string) => ({ kind, duration, label })
  const steps = [step('warmup', 600, 'Samen inlopen'), ...Array.from({ length: 8 }, () => [step('fast', 60, 'Vlot, ieder je eigen tempo'), step('easy', 105, 'Keer om, dribbel terug')]).flat(), step('cooldown', 300, 'Samen uitlopen')]
  const total = steps.reduce((sum, item) => sum + item.duration, 0)
  const t = Array.from({ length: total / 5 + 1 }, (_, index) => index * 5)
  const isFast = (second: number): boolean => second >= 600 && second < 1920 && (second - 600) % 165 < 60
  const run = (calm: number, quick: number, low: number, high: number, back = 0) => {
    let place = 0
    let [meters, beats] = [0, low - 20]
    const [d, hr, ll]: [number[], number[], [number, number][]] = [[], [], []]
    for (const second of t) {
      d.push(meters)
      hr.push(Math.round(beats))
      ll.push([52.42 + place / 111_195, 5.83 + 0.002 * Math.sin(place / 600)])
      // The fastest turns around after each fast part, until they meet again.
      const turned = back > 0 && !isFast(second) && second >= 660 && second < 1920 && (second - 660) % 165 < back
      place += 5 * (isFast(second) ? quick : turned ? -1.7 : back > 0 ? 1.7 : calm)
      meters += 5 * (isFast(second) ? quick : calm)
      beats += ((isFast(second) ? high : low) - beats) * 0.12
    }
    return { t, d, hr, ll }
  }
  const activity = { id: 'garmin-1', updatedAt: 1, name: 'Hardlopen', sport: 'Run', source: 'garmin', startedAt, distance: 6400, movingTime: total, elapsedTime: total, avgHr: 148, maxHr: 172, detail: 'ok' }
  const history = { id: '0193a1c2-7d4e-7f00-8a00-0000000000bb', updatedAt: 1, trainingId: 'preset-duo-terug-1', name: 'Samen 8 × 1 minuut', startedAt, elapsed: total, planned: total, completed: true, duo: 'fast', activityId: 'garmin-1', stepLog: { steps, marks: [[startedAt, 0, 1], [startedAt + total * 1000, total * 1000, 0]] } }
  const watch = { id: '0193a1c2-7d4e-7f00-8a00-0000000000aa', own: false, person: 'Partner', sport: 'run', startedAt, seconds: total, distance: 5100, avgHr: 154, maxHr: 176, athlete: 'female', otherAthlete: 'male', heartMax: 182 }
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [history], profile: [{ id: 'athlete', updatedAt: 1, maxHr: 188 }], activities: [activity] } }))
  await page.route('**/api/activities/*/detail', (route) => route.fulfill({ json: { activity, streams: run(2.6, 4.3, 138, 176, 25) } }))
  await page.route('**/api/people/workouts', (route) => route.fulfill({ json: { workouts: [watch] } }))
  await page.route('**/api/people/workouts/*', (route) => route.fulfill({ json: { ...watch, streams: run(1.7, 3, 142, 178) } }))

  await page.goto(`/#/analyse/${history.id}`)
  await page.getByRole('link', { name: 'Bekijk jullie samen' }).click()
  await expect(page.getByRole('heading', { name: 'Jullie kregen allebei een goede prikkel' })).toBeVisible()
  const [me, partner] = [page.getByRole('region', { name: 'Jij' }), page.getByRole('region', { name: 'Partner' })]
  await expect(me).toContainText('Vlot, ieder je eigen tempo')

  await expect(page.locator('.route-runner text')).toHaveText(['Jij', 'Partner'])
  await expect(page.getByText(/van de tijd liepen jullie bij elkaar/)).toBeVisible()

  const chart = page.getByRole('slider', { name: 'Moment in de training' })
  await expect(page.getByRole('button', { name: /Toon vlot stuk/ })).toHaveCount(8)
  await page.getByRole('button', { name: 'Toon vlot stuk 3 in beeld' }).click()
  await expect(chart).toHaveAttribute('aria-valuenow', '970')
  await chart.press('ArrowRight')
  await chart.press('ArrowRight')
  await expect(me).toContainText('Keer om, dribbel terug')
  await expect(partner).toContainText('Herstel: wandel en dribbel door')

  await page.getByRole('button', { name: /^op \d+:\d+$/ }).click()
  await expect(page.locator('.apart-now')).toContainText(/\d+ m uit elkaar/)

  expect(await findLayoutProblems(page)).toEqual([])
  const before = Number(await chart.getAttribute('aria-valuenow'))
  await page.getByRole('button', { name: 'Afspelen' }).click()
  await expect.poll(async () => Number(await chart.getAttribute('aria-valuenow'))).toBeGreaterThan(before + 20)
  await page.getByRole('button', { name: 'Pauze' }).click()
})

/** The route of the one with the Watch, also when that person trained alone, and as a file. */
test('shows the route from the Watch and saves it as GPX', async ({ page }) => {
  await mockApi(page)
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  const startedAt = Date.now() - 86_400_000
  const t = Array.from({ length: 360 }, (_, index) => index * 5)
  const ll = t.map((second) => [52.41 + 0.006 * Math.sin(second / 286), 5.82 + 0.01 * Math.cos(second / 286)])
  const watch = { id: '0193a1c2-7d4e-7f00-8a00-0000000000aa', own: false, person: 'Partner', sport: 'run', startedAt, seconds: 1800, distance: 4210, avgHr: 156, maxHr: 178 }
  await page.route('**/api/people/workouts/*', (route) => route.fulfill({ json: { ...watch, streams: { t, d: t.map((s) => s * 2.34), hr: t.map((s) => Math.round(150 + 18 * Math.sin(s / 90))), alt: t.map((s) => 20 + 8 * Math.sin(s / 200)), ll } } }))
  await page.goto(`/#/samen/${watch.id}`)
  await expect(page.getByRole('heading', { name: 'Route', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Vlieg over deze training' })).toBeVisible()
  await expect(page.getByText('geen route binnen')).toBeHidden()
  // The map cuts off its own tiles on purpose.
  expect((await findLayoutProblems(page)).filter((problem) => !problem.includes('div.route-map'))).toEqual([])
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'GPX opslaan' }).click()
  expect((await download).suggestedFilename()).toMatch(/^training-\d{4}-\d{2}-\d{2}\.gpx$/)
})
