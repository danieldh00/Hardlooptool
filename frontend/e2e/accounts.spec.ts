import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

test('creates an account for someone else', async ({ page }) => {
  await mockApi(page)
  await page.goto('/#/settings')
  await page.getByRole('link', { name: 'Accounts' }).click()

  await page.getByLabel('Naam').fill('Partner')
  await page.getByLabel('E-mailadres').fill('partner@example.com')
  await page.getByLabel('Wachtwoord voor dit account').fill('een lang wachtwoord')
  await page.getByLabel('Je eigen wachtwoord').fill('mijn eigen wachtwoord')
  await page.getByRole('button', { name: 'Account aanmaken' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'Het account voor Partner is klaar' })).toBeVisible()
  expect(await findLayoutProblems(page)).toEqual([])
})
