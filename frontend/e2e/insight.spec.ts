import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** The screens that look across all trainings: log, form, goals and comparing. */

const DAY = 86_400_000
/** A fixed day: the log starts on a Monday, so the number of days with a training depends on the weekday. */
const NOW = Date.UTC(2026, 11, 26, 11)
const activities = Array.from({ length: 60 }, (_, i) => ({
  id: `strava-${String(i)}`, updatedAt: 1, name: 'Duurloop', sport: i % 4 === 0 ? 'Ride' : 'Run', source: 'strava',
  startedAt: NOW - i * 5 * DAY, distance: i % 4 === 0 ? 40_000 : 8_000, movingTime: i % 4 === 0 ? 5400 : 2700, elapsedTime: 5400, avgHr: 145, elevation: 60, detail: 'ok',
}))

const inDays = (days: number): string => new Date(NOW + days * DAY).toISOString().slice(0, 10)
const trainings = [{ id: 't-1', updatedAt: 1, name: 'Duurloop', notes: '', items: [{ type: 'step', kind: 'run', duration: 2700 }], plannedDates: [3, 10, 17].map(inDays) }]

async function open(page: Page, path: string): Promise<{ profile: () => Record<string, unknown> }> {
  await page.clock.setFixedTime(NOW)
  await mockApi(page)
  let profile: Record<string, unknown> = { id: 'athlete', updatedAt: 1, raceDistance: 5000, raceTime: 1500, maxHr: 190, restHr: 50 }
  await page.route('**/api/sync', (route) => {
    const sent = (route.request().postDataJSON() as { profile?: Record<string, unknown>[] } | null)?.profile?.[0]
    if (sent) profile = sent
    return route.fulfill({ json: { trainings, history: [], profile: [profile], activities } })
  })
  await page.goto(path)
  return { profile: () => profile }
}

test('the log shows a circle per day and opens the training', async ({ page }) => {
  await open(page, '/#/inzicht/log')
  await expect(page.locator('.log-day a')).toHaveCount(37)
  expect(await findLayoutProblems(page)).toEqual([])
  await page.getByRole('button', { name: 'Eerdere weken' }).click()
  await expect(page.locator('.log-day a')).toHaveCount(60)
  await page.locator('.log-day a').first().click()
  await expect(page).toHaveURL(/#\/analyse\/strava-/)
})

test('the form can be read per day', async ({ page }) => {
  await open(page, '/#/inzicht/vorm')
  const slider = page.getByRole('slider', { name: 'Dag in de grafiek' })
  await expect(slider).toHaveAttribute('aria-valuenow', '90')
  await slider.press('ArrowLeft')
  await expect(slider).toHaveAttribute('aria-valuenow', '89')
  // The planned trainings carry the line on, four weeks past today.
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuenow', '118')
  await expect(page.locator('.form-day')).toContainText('met je planning')
  await page.getByRole('button', { name: 'Jaar', exact: true }).click()
  await expect(slider).toHaveAttribute('aria-valuenow', '364')
  await expect(page.locator('.form-state')).toContainText('Belasting in die week')
  expect(await findLayoutProblems(page)).toEqual([])
})

test('a goal is added, changed and removed, and is stored with the account', async ({ page }) => {
  const server = await open(page, '/#/inzicht/doelen')
  await page.getByRole('button', { name: 'Doel toevoegen' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Per').selectOption('year')
  await dialog.getByLabel('Hoeveel').fill('1000')
  await dialog.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByRole('heading', { name: 'Hardlopen, 1.000 km per jaar' })).toBeVisible()
  await expect.poll(() => server.profile().goals).toEqual([{ sport: 'run', measure: 'km', period: 'year', target: 1000 }])
  await page.getByRole('button', { name: 'Doel toevoegen' }).click()
  await dialog.getByLabel('Sport').selectOption('')
  await dialog.getByLabel('Wat tel je').selectOption('count')
  await dialog.getByLabel('Hoeveel').fill('1')
  await dialog.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.locator('.goals article').nth(1)).toContainText('Gehaald')
  expect(await findLayoutProblems(page)).toEqual([])
  await page.getByRole('button', { name: /^Aanpassen: Hardlopen/ }).click()
  await dialog.getByRole('button', { name: 'Verwijderen' }).click()
  await expect(page.locator('.goals article')).toHaveCount(1)
})

test('this period is compared with the ones before', async ({ page }) => {
  await open(page, '/#/inzicht/vergelijken')
  await expect(page.locator('main li, .insight li').first()).toBeVisible()
  await page.getByRole('button', { name: 'Afstand' }).click()
  await expect(page.locator('.figure')).toContainText('km')
  await page.getByRole('button', { name: 'Krachttraining' }).waitFor({ state: 'detached' })
  await page.getByRole('slider', { name: 'Dag in de periode' }).press('Home')
  await expect(page.getByText('Dag 1', { exact: true })).toBeVisible()
  expect(await findLayoutProblems(page)).toEqual([])
})
