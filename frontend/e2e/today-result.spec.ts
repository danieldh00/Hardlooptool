import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** After the training of today the start screen shows how it went, instead of the same training to start again. */

const easy = (seconds: number, speed: number, hr: number) => ({ seconds, speed, hr })
const laps = [easy(599, 2.88, 156), ...[116, 115, 112, 115, 116, 114].flatMap((time) => [easy(time, 400 / time, 182), easy(20, 1.65, 187), easy(100, 2.05, 175)]), easy(300, 2.28, 168)]
const t = [0]
const d = [0]
const hr = [110]
for (const lap of laps) {
  for (let i = 0; i < lap.seconds; i++) {
    t.push(t.length)
    d.push((d[d.length - 1] ?? 0) + lap.speed)
    hr.push(Math.round((hr[hr.length - 1] ?? 0) + (lap.hr - (hr[hr.length - 1] ?? 0)) * 0.06))
  }
}

test('shows how the training of today went, and what is next', async ({ page }) => {
  const now = Date.now()
  // Just after midnight the run would belong to yesterday.
  await page.clock.setFixedTime(new Date(new Date(now).setHours(17, 27, 0, 0)))
  const startedAt = new Date(now).setHours(16, 35, 0, 0)
  const today = new Date(startedAt)
  const day = (add: number): string => new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + add)).toISOString().slice(0, 10)
  const items = [
    { type: 'step', kind: 'warmup', duration: 600 },
    { type: 'repeat', times: 6, steps: [{ type: 'step', kind: 'fast', duration: 120, distance: 400, label: 'Snel & ontspannen (~400 m)', target: 'sp400' }, { type: 'step', kind: 'walk', duration: 20, label: 'Wandelen' }, { type: 'step', kind: 'easy', duration: 100, label: 'Dribbelen' }] },
    { type: 'step', kind: 'cooldown', duration: 300 },
  ]
  const training = (id: string, name: string, add: number) => ({ id, updatedAt: 1, name, items, plannedDates: [day(add)], planId: 'plan' })
  const activity = (id: string, at: number, best: number) => ({ id, updatedAt: 1, name: 'Elburg Hardlopen', sport: 'Run', source: 'garmin', startedAt: at, distance: 6225, movingTime: 2301, elapsedTime: 2310, avgHr: 171, detail: 'ok', bestEfforts: { 400: best, 1000: best * 2.7 } })
  await mockApi(page)
  await page.route('**/api/sync', (route) =>
    route.fulfill({
      json: {
        trainings: [training('nu', '5 km wk 2: 6 × 400 m souplesse', 0), training('straks', '5 km wk 2: Wisselduurloop 45 min', 3)],
        history: [{ id: 'auto-garmin-2', updatedAt: 1, trainingId: 'nu', name: '5 km wk 2: 6 × 400 m souplesse', startedAt, elapsed: 2301, planned: 2340, completed: true, distance: 6225, avgHr: 171, activityId: 'garmin-2' }],
        profile: [],
        activities: [activity('garmin-1', startedAt - 18 * 86_400_000, 118), activity('garmin-2', startedAt, 112)],
      },
    }),
  )
  await page.route('**/api/activities/garmin-2/detail', (route) => route.fulfill({ json: { activity: { laps: null, bestEfforts: null }, streams: { t, d, hr } } }))
  await page.goto('/#/')

  const result = page.locator('.today-result')
  await expect(result.getByRole('heading', { name: '6 × 400 m souplesse' })).toBeVisible()
  await expect(result.locator('.result-title')).toHaveText('Snel en heel gelijkmatig')
  await expect(result.locator('.result-bars li')).toHaveCount(6)
  await expect(page.locator('.result-notes')).toContainText('Sneller dan ooit: 400 m in 1:52 (was 1:58)')
  expect(await findLayoutProblems(page)).toEqual([])

  await result.getByRole('button', { name: 'Volgende training' }).click()
  await expect(page.locator('.today-plan h2')).toHaveText('Wisselduurloop 45 min')
  await page.reload()
  await page.getByRole('link', { name: 'Bekijk je training' }).click()
  await expect(page).toHaveURL(/\/analyse\/auto-garmin-2/)
})
