import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

const start = '/#/run/preset%3Asp5k2-w1-t1'

/** The shared profile as one of the two filled it in; the account of the tests is the fastest. */
const profile = { athlete: { id: 'athlete', updatedAt: 1, activeProgram: 'souplesse5k', raceDistance: 5000, raceTime: 1260, runners: { fast: 'Daniël', steady: 'Partner', steadyTime: 1950 } } }

async function open(page: Page, second: number, path = start): Promise<void> {
  await page.clock.install({ time: Date.UTC(2026, 11, 27, 9, 0, second) })
  await mockApi(page)
  await page.addInitScript((value) => { localStorage.setItem('hl:profile', JSON.stringify(value)) }, profile)
  await page.goto(path)
}

const steps = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('hl:activeRun') ?? 'null') as { startedAt: number; duo?: string; steps: { label: string; duration: number }[] })

test('two phones start a schema training together and each gets its own steps', async ({ page, browser }) => {
  await open(page, 2)
  // The account says whose phone it is.
  await expect(page.getByRole('button', { name: 'Daniël' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.runner-lines')).toContainText('8 × 1 min op')
  expect(await findLayoutProblems(page)).toEqual([])
  const context = await browser.newContext()
  const other = await context.newPage()
  await open(other, 6)
  await other.getByRole('button', { name: 'Partner' }).click()

  // The taps are seconds apart, the start is the same half minute.
  await page.locator('[data-act=go]').click()
  await other.locator('[data-act=go]').click()
  await expect(page.locator('.now-rep')).toHaveText('Start om 10:00:30')
  await expect(other.locator('.now-rep')).toHaveText('Start om 10:00:30')

  const [mine, theirs] = [await steps(page), await steps(other)]
  const goAt = (run: typeof mine): number => run.startedAt + (run.steps[0]?.duration ?? 0) * 1000
  expect(Math.abs(goAt(mine) - goAt(theirs))).toBeLessThan(20)
  expect([mine.steps[3]?.label, theirs.steps[3]?.label]).toEqual(['Keer om, dribbel terug', 'Herstel: wandel en dribbel door'])

  for (const phone of [page, other]) {
    await phone.locator('[data-act=skip]').click()
    await phone.locator('[data-act=skip]').click()
    await expect(phone.locator('.now-label')).toHaveText('Snel & ontspannen, eigen tempo')
  }
  const pace = async (phone: Page): Promise<string> => (await phone.locator('.now-target').textContent()) ?? ''
  expect(await pace(page)).toContain('/km')
  expect(await pace(other)).not.toBe(await pace(page))
  await context.close()
})

test('can be run alone for once', async ({ page }) => {
  await open(page, 2)
  await page.getByRole('button', { name: 'Vandaag loop ik alleen' }).click()
  await page.locator('[data-act=go]').click()
  await expect(page).toHaveURL(/active/)
  const run = await steps(page)
  expect(run.duo).toBeUndefined()
  expect(run.steps[3]?.label).toBe('Herstel: eerst wandelen, dan dribbelen')
})

test('shows what both do on the first screen, and the week of the schema below it', async ({ page }) => {
  await open(page, 2, '/#/')
  await expect(page.locator('.today-plan')).toContainText('8 × 200 m')
  await expect(page.locator('.today .runner-lines')).toContainText('Partner')
  await expect(page.locator('.schema > .schema-row')).toHaveCount(2)
  expect(await findLayoutProblems(page)).toEqual([])
})

test('fills in who runs along once, for both phones', async ({ page }) => {
  await mockApi(page)
  await page.goto('/#/settings/samen')
  await page.getByLabel('Wie loopt rustiger?').fill('Partner')
  await page.getByLabel('Tijd van die loper op 5 km').fill('5:00')
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByText('Vul een tijd in als 32:30')).toBeVisible()
  await page.getByLabel('Tijd van die loper op 5 km').fill('32:30')
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('hl:profile') ?? '{}') as { athlete?: { runners?: unknown } }).athlete?.runners)).toEqual({ fast: 'Daniël', steady: 'Partner', steadyTime: 1950 })
  expect(await findLayoutProblems(page)).toEqual([])
})

test('picks the steadier runner from the two accounts, with nobody chosen beforehand', async ({ page }) => {
  await mockApi(page)
  await page.route('**/api/accounts', (route) => route.fulfill({ json: { accounts: [{ id: '1', name: 'Daniël', email: 'a@example.com' }, { id: '2', name: 'Partner', email: 'b@example.com' }] } }))
  await page.goto('/#/settings/samen')
  const [fast, steady] = [page.getByRole('button', { name: 'Daniël' }), page.getByRole('button', { name: 'Partner' })]
  await expect(fast).toHaveAttribute('aria-pressed', 'false')
  await expect(steady).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByText('Kies eerst wie rustiger loopt')).toBeVisible()
  await steady.click()
  await expect(page.getByText('De tijd van Daniël vul je in bij de Coach')).toBeVisible()
  expect(await findLayoutProblems(page)).toEqual([])
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('hl:profile') ?? '{}') as { athlete?: { runners?: unknown } }).athlete?.runners)).toEqual({ fast: 'Daniël', steady: 'Partner', steadyTime: null })
  await page.goto('/#/coach')
  await page.getByRole('button', { name: 'Niveau aanpassen' }).click()
  await expect(page.getByText('vul hier de tijd van Daniël in')).toBeVisible()
})

test('asks who you are when nobody filled that in', async ({ page }) => {
  await mockApi(page)
  await page.goto(start)
  await page.locator('[data-act=go]').click()
  await expect(page.getByText('Kies eerst wie jij bent')).toBeVisible()
  await expect(page).toHaveURL(/sp5k2-w1-t1/)
})
