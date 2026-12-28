import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** As a tap on a link in the app does it, so the back button has a step to take back. */
async function go(page: Page, href: string): Promise<void> {
  const link = page.getByRole('link', { name: 'Vandaag' })
  await expect(link).toBeVisible()
  await page.evaluate(async (target) => {
    const root = document.querySelector('#root') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => Promise<unknown> } } } } }
    await root.__vue_app__.config.globalProperties.$router.push(target)
  }, href.slice(1))
}

test('a half-made training is not thrown away without asking', async ({ page }) => {
  await mockApi(page)
  await page.goto('/#/plan')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await go(page, '#/edit/new')
  await page.getByPlaceholder('Naam van de training').fill('Rondje bos')
  const menu = page.getByRole('navigation', { name: 'Hoofdmenu' })
  await menu.getByRole('link', { name: 'Plan' }).click()
  const question = page.getByRole('dialog', { name: 'Wijzigingen weggooien?' })
  await question.getByRole('button', { name: 'Verder bewerken' }).click()
  await expect(page.getByPlaceholder('Naam van de training')).toHaveValue('Rondje bos')

  // The back button of the phone asks as well.
  await page.goBack()
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Verder bewerken' }).click()
  await expect(page).toHaveURL(/#\/edit\/new$/)

  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page).toHaveURL(/#\/$/)
  await expect(question).toHaveCount(0)

  await page.goto('/#/edit/new')
  await expect(page.getByPlaceholder('Naam van de training')).toHaveValue('')
  await menu.getByRole('link', { name: 'Plan' }).click()
  await expect(page).toHaveURL(/#\/plan$/)
})

test('back closes an open sheet, and a wrong time is named in that sheet', async ({ page }) => {
  await mockApi(page)
  await page.goto('/#/plan')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await go(page, '#/coach')
  const sheet = page.getByRole('dialog', { name: 'Mijn niveau' })
  await page.getByRole('button', { name: 'Niveau aanpassen' }).click()
  await sheet.getByLabel('Tijd').fill('21')
  await sheet.getByRole('button', { name: 'Opslaan' }).click()
  await expect(sheet.getByText('Vul de tijd in als 27:30')).toBeVisible()
  await sheet.getByLabel('Tijd').fill('2130')
  await sheet.getByRole('button', { name: 'Opslaan' }).click()
  await expect(sheet.getByText('Kies de afstand die bij deze tijd hoort')).toBeVisible()
  await expect(sheet.getByText('21 minuten en 30 seconden')).toBeVisible()
  expect(await findLayoutProblems(page)).toEqual([])

  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await expect(page).toHaveURL(/#\/coach$/)
  await page.goBack()
  await expect(page).toHaveURL(/#\/plan$/)
})
