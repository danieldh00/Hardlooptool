import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'

test.use({ serviceWorkers: 'allow' })

test('starts without internet and opens screens that were not opened before', async ({ page, context }) => {
  await mockApi(page)
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  // The list of files is complete once the worker took over the page.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toBeVisible()
  await page.goto('/#/route')
  await expect(page.getByRole('heading', { name: 'Route' })).toBeVisible()
  await page.goto('/#/history')
  await expect(page.getByRole('heading', { name: 'Geschiedenis' })).toBeVisible()
})

test('a new page from the server goes before the kept one', async ({ page }) => {
  await mockApi(page)
  await page.goto('/')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  const kept = await page.evaluate(async () => {
    const [name] = await caches.keys()
    const cache = await caches.open(name ?? '')
    await cache.put('/', new Response('<h1>oud</h1>', { headers: { 'Content-Type': 'text/html' } }))
    return (await cache.keys()).length
  })
  expect(kept).toBeGreaterThan(40)
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toBeVisible()
  await expect(page.getByText('oud', { exact: true })).toHaveCount(0)
})
