import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

test('changes the own password, signs out the other devices and then this one', async ({ page }) => {
  await mockApi(page)
  let sent: unknown = null
  await page.route('**/api/auth/user/password', (route) => {
    sent = route.request().postDataJSON()
    return route.fulfill({ status: 200, json: '' })
  })
  await page.route('**/api/account/sessions/end-others', (route) => route.fulfill({ json: { ended_sessions: 2 } }))
  await page.goto('/#/settings')
  await page.getByRole('link', { name: 'Jouw account' }).click()

  await page.getByLabel('Huidig wachtwoord').fill('mijn oude wachtwoord')
  await page.getByLabel('Nieuw wachtwoord (min. 12 tekens)').fill('een lang wachtwoord')
  await page.getByLabel('Herhaal nieuw wachtwoord').fill('iets anders')
  await page.getByRole('button', { name: 'Wachtwoord wijzigen' }).click()
  await expect(page.getByText('De wachtwoorden zijn niet gelijk')).toBeVisible()
  expect(sent).toBeNull()
  await page.getByLabel('Herhaal nieuw wachtwoord').fill('een lang wachtwoord')
  await page.getByRole('button', { name: 'Wachtwoord wijzigen' }).click()
  await expect(page.getByText('Wachtwoord gewijzigd')).toBeVisible()
  expect(sent).toEqual({ current_password: 'mijn oude wachtwoord', password: 'een lang wachtwoord', password_confirmation: 'een lang wachtwoord' })

  await page.getByRole('button', { name: 'Overal elders uitloggen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Uitloggen' }).click()
  await expect(page.getByText('Je andere toestellen zijn uitgelogd')).toBeVisible()
  await expect(page).toHaveURL(/settings\/inloggen/)

  await page.getByRole('button', { name: 'Uitloggen', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Uitloggen op dit toestel?' })).toBeVisible()
  expect(await findLayoutProblems(page)).toEqual([])
  await page.getByRole('dialog').getByRole('button', { name: 'Uitloggen' }).click()
  await expect(page).toHaveURL(/#\/login$/)
  expect(await page.evaluate(() => localStorage.getItem('hl:me'))).toBeNull()
})
