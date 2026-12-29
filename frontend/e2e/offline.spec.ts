import { expect, test, type Page } from '@playwright/test'

import { mockApi, owner } from './support/api-mock'

test.use({ serviceWorkers: 'allow' })

/** The app as it is on a phone that was used before: files, page and account are there. */
async function openBefore(page: Page): Promise<void> {
  await mockApi(page)
  await page.goto('/')
  // The list of files is complete once the worker took over the page.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null && localStorage.getItem('hl:me') !== null)
}

test('starts without internet and opens screens that were not opened before', async ({ page, context }) => {
  await openBefore(page)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toBeVisible()
  await page.goto('/#/route')
  await expect(page.getByRole('heading', { name: 'Route' })).toBeVisible()
  await page.goto('/#/history')
  await expect(page.getByRole('heading', { name: 'Trainingen' })).toBeVisible()
  // Without reception the app still knows whose phone it is.
  await page.goto('/#/settings')
  await expect(page.getByText('Offline: wijzigingen worden automatisch')).toBeVisible()
  await expect(page.getByText('Niet ingelogd')).toHaveCount(0)
})

test('shows the screen at once when the server does not answer', async ({ page }) => {
  await openBefore(page)
  await page.route('**/api/**', () => new Promise(() => undefined))
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 4000 })
})

test('opens with the page on the phone, and keeps a new page only when its files are the same', async ({ page }) => {
  await openBefore(page)
  const put = (extra: string) => page.evaluate(async (text) => {
    const name = (await caches.keys()).find((key) => key.startsWith('app-')) ?? ''
    const cache = await caches.open(name)
    const html = await (await cache.match('/'))?.text() ?? ''
    await cache.put('/', new Response(html.replace('</body>', `${text}</body>`), { headers: { 'Content-Type': 'text/html' } }))
    return (await cache.keys()).length
  }, extra)
  const keptHas = (text: string) => page.evaluate(async (part) => (await (await caches.match('/'))?.text() ?? '').includes(part), text)

  expect(await put('<p>bewaard</p>')).toBeGreaterThan(40)
  await page.reload()
  await expect(page.getByText('bewaard', { exact: true })).toHaveCount(1)
  // Same files: the page of the server takes its place for the next start.
  await expect.poll(() => keptHas('<p>bewaard</p>')).toBe(false)

  await put('<p>vorige versie</p><link rel="prefetch" href="/assets/oud-123.js">')
  await page.reload()
  await expect(page.getByText('vorige versie', { exact: true })).toHaveCount(1)
  await page.waitForTimeout(500)
  expect(await keptHas('vorige versie')).toBe(true)
})

test('a sign-in that ran out does not end a running training', async ({ page }) => {
  await openBefore(page)
  await page.goto('/#/run/preset%3Asp5k2-w1-t1')
  await page.getByRole('button', { name: 'Vandaag loop ik alleen' }).click()
  await page.locator('[data-act=go]').click()
  await expect(page.locator('.controls')).toBeVisible()
  await page.route('**/api/sync', (route) => route.fulfill({ status: 401, json: { message: 'Unauthenticated.' } }))
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { message: 'Unauthenticated.' } }))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Log straks opnieuw in')).toBeVisible()
  await expect(page).toHaveURL(/run\/active/)
  await page.locator('[data-act=stop]').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Stoppen' }).click()
  await expect(page.locator('.done')).toContainText('Gestopt')
  await page.getByRole('link', { name: /Naar overzicht|Overslaan/ }).click()
  await expect(page).toHaveURL(/#\/login/)
})

test('without reception the steadier runner stays the steadier runner', async ({ page, context }) => {
  const profile = { id: 'athlete', updatedAt: 1, activeProgram: 'souplesse5k', raceDistance: 5000, raceTime: 1260, runners: { fast: 'Ander', steady: owner.name, steadyTime: 1950 } }
  await page.addInitScript((value) => { localStorage.setItem('hl:profile', JSON.stringify(value)) }, { athlete: profile })
  await openBefore(page)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await page.goto('/#/run/preset%3Asp5k2-w1-t1')
  await page.getByRole('button', { name: 'Vandaag loop ik alleen' }).click()
  await page.locator('[data-act=go]').click()
  await expect(page).toHaveURL(/active/)
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('hl:activeRun') ?? '{}') as { duo?: string }).duo)).toBe('steady')
})
