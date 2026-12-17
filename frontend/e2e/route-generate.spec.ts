import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'

/**
 * "Maak routes" end to end with a mocked network: the road data comes from the server cache (`/api/roads`), in rounds when
 * the server is still filling tiles, or straight from Overpass when the server cannot help. A route must appear in every case.
 */

const LAT = 52.41
const LON = 5.89
const start = { lat: LAT + 0.0135, lon: LON + 0.022 }

/** A 3 x 3 km grid of lit residential streets around the start. */
function grid(): { id: number; tags: Record<string, string>; geometry: { lat: number; lon: number }[] }[] {
  const ways = []
  let id = 1
  for (let k = 0; k <= 30; k++) {
    const row = Array.from({ length: 31 }, (_, i) => ({ lat: LAT + k * 0.0009, lon: LON + i * 0.00147 }))
    const column = Array.from({ length: 31 }, (_, j) => ({ lat: LAT + j * 0.0009, lon: LON + k * 0.00147 }))
    ways.push({ id: id++, tags: { highway: 'residential', lit: 'yes' }, geometry: row })
    ways.push({ id: id++, tags: { highway: 'residential', lit: 'yes' }, geometry: column })
  }
  return ways
}

async function mockWorld(page: Page, roads: (call: number) => { status: number; json: unknown }): Promise<{ roadCalls: () => number; overpassCalls: () => number }> {
  let roadCalls = 0
  let overpassCalls = 0
  await mockApi(page)
  await page.route('**/api/roads?**', (route) => route.fulfill(roads(++roadCalls)))
  await page.route('**/api/roads/warm', (route) => route.fulfill({ json: { state: 'none', total: 0, missing: 0, radius: 0 } }))
  await page.route('**/nominatim.openstreetmap.org/**', (route) =>
    route.fulfill({ json: [{ display_name: 'Testlaan 1, \'t Harde, Nederland', lat: String(start.lat), lon: String(start.lon) }] }),
  )
  await page.route('**/overpass*/**', (route) => {
    overpassCalls++
    return route.fulfill({ json: { elements: grid().map((w) => ({ type: 'way', ...w })) } })
  })
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  return { roadCalls: () => roadCalls, overpassCalls: () => overpassCalls }
}

async function makeRoutes(page: Page, km: string): Promise<void> {
  await page.goto('/#/route')
  await page.locator('input[name="start"]').fill('Testlaan 1, \'t Harde')
  await page.locator('input[name="km"]').fill(km)
  await page.getByRole('button', { name: 'Maak routes' }).click()
}

const found = (page: Page) => page.locator('.route-tabs').getByRole('button', { name: /^Route 1/ })

test('makes routes from the roads of the server cache', async ({ page }) => {
  const world = await mockWorld(page, () => ({ status: 200, json: { ways: grid(), cachedAt: Date.now() } }))
  await makeRoutes(page, '5')
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  expect(world.roadCalls()).toBe(1)
  expect(world.overpassCalls()).toBe(0)
})

test('does not wait for a server that is still filling tiles: Overpass answers in parallel', async ({ page }) => {
  const world = await mockWorld(page, (call) =>
    call < 3 ? { status: 202, json: { pending: 9 - call * 3, ways: [], cachedAt: null } } : { status: 200, json: { ways: grid(), cachedAt: Date.now() } },
  )
  await makeRoutes(page, '5')
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  expect(world.overpassCalls()).toBeLessThanOrEqual(1)
})

test('makes routes even when the server only ever says "still filling"', async ({ page }) => {
  const world = await mockWorld(page, () => ({ status: 202, json: { pending: 5, ways: [], cachedAt: null } }))
  await makeRoutes(page, '5')
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  expect(world.overpassCalls()).toBe(1)
})

test('goes to Overpass directly when the server cannot deliver roads', async ({ page }) => {
  const world = await mockWorld(page, () => ({ status: 502, json: { error: 'overpass_unavailable', message: 'Wegenkaart tijdelijk niet beschikbaar' } }))
  await makeRoutes(page, '5')
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  expect(world.overpassCalls()).toBe(1)
})

test('goes to Overpass directly when the server answers without any road', async ({ page }) => {
  const world = await mockWorld(page, () => ({ status: 200, json: { ways: [], cachedAt: Date.now() } }))
  await makeRoutes(page, '5')
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  expect(world.overpassCalls()).toBe(1)
})

test('makes a longer route (8 km) too', async ({ page }) => {
  await mockWorld(page, () => ({ status: 200, json: { ways: grid(), cachedAt: Date.now() } }))
  await makeRoutes(page, '8')
  await expect(found(page)).toBeVisible({ timeout: 30_000 })
})
