import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

const start = '/#/run/preset%3Aduo-terug-1'

async function begin(page: Page, role: string, second: number): Promise<void> {
  await page.clock.install({ time: Date.UTC(2026, 11, 27, 9, 0, second) })
  await mockApi(page)
  await page.goto(start)
  await page.getByRole('button', { name: role }).click()
}

const steps = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('hl:activeRun') ?? 'null') as { startedAt: number; duo: string; steps: { label: string; duration: number }[] })

test('two phones start together and each gets its own steps', async ({ page, browser }) => {
  await begin(page, 'Ik ben de snelste', 2)
  expect(await findLayoutProblems(page)).toEqual([])
  const context = await browser.newContext()
  const other = await context.newPage()
  await begin(other, 'Ik loop rustiger', 6)
  await other.getByLabel('Jouw tijd op 5 km').fill('5:00')
  await other.locator('[data-act=go]').click()
  await expect(other.getByText('Vul een tijd in als 32:30')).toBeVisible()
  await other.getByLabel('Jouw tijd op 5 km').fill('32:30')
  expect(await findLayoutProblems(other)).toEqual([])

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
  }
  await expect(page.locator('.now-label')).toHaveText('Vlot, ieder je eigen tempo')
  await expect(other.locator('.now-target')).toContainText('/km')
  await context.close()
})

test('asks who you are before the first start', async ({ page }) => {
  await mockApi(page)
  await page.goto(start)
  await page.locator('[data-act=go]').click()
  await expect(page.getByText('Kies eerst wie jij bent')).toBeVisible()
  await expect(page).toHaveURL(/duo-terug-1/)
})
