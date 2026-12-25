import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

test('sends a guest to the login screen and back to the requested page afterwards', async ({ page }) => {
  await mockApi(page, 'guest')
  await page.goto('/#/')
  await expect(page).toHaveURL(/#\/login\?terug=/)
  await expect(page.getByRole('heading', { level: 1, name: 'Workout tracker' })).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)

  await page.getByLabel('E-mailadres').fill('daniel@example.com')
  await page.getByLabel('Wachtwoord').fill('een lang wachtwoord')
  await page.getByRole('button', { name: 'Inloggen' }).click()

  // On failure this prints the message the form shows, which says more than an unchanged address.
  await expect(page.locator('#app')).not.toContainText('Log in met je e-mailadres')
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.getByRole('navigation')).toBeVisible()
})

test('shows the server message for wrong credentials', async ({ page }) => {
  await mockApi(page, 'guest')
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ status: 422, json: { message: 'Onjuiste gegevens.', errors: { email: ['Onjuiste gegevens.'] } } }),
  )
  await page.goto('/#/login')
  await page.getByLabel('E-mailadres').fill('daniel@example.com')
  await page.getByLabel('Wachtwoord').fill('fout')
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await expect(page.getByText('Onjuiste gegevens.')).toBeVisible()
})
