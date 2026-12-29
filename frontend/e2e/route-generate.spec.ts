import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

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

test('makes a route for one training, keeps it and shows it when the training opens', async ({ page }) => {
  await mockWorld(page, () => ({ status: 200, json: { ways: grid(), cachedAt: Date.now() } }))
  await page.goto('/#/route')
  await page.locator('input[name="start"]').fill('Testlaan 1, \'t Harde')
  await page.locator('select[name="training"]').selectOption({ label: 'Intervallen 6 × 2 minuten' })
  await expect(page.locator('input[name="km"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Maak routes' }).click()
  await expect(found(page)).toBeVisible({ timeout: 30_000 })

  await expect(page.locator('.route-legs li')).toHaveCount(6)
  await expect(page.locator('.route-pin')).toHaveCount(6)
  // Tiles run past the edge of both maps, and the numbers lie on the track, on purpose.
  const problems = (await findLayoutProblems(page)).filter((p) => !p.includes('div.route-map') && !p.includes('div.warm-map') && !p.includes('<polyline>') && !/<(circle|text|g)/.test(p))
  expect(problems).toEqual([])

  await page.locator('.route-legs button').nth(2).click()
  await page.getByRole('button', { name: 'Verlichting op de kaart' }).click()
  await expect(page.locator('.route-pin')).toHaveCount(0)

  await page.getByRole('button', { name: 'Bewaar bij je training' }).click()
  await expect(page.getByRole('button', { name: 'Bewaard bij je training' })).toBeVisible()
  await page.goto('/#/run/preset%3Aintervals-400')
  await expect(page.locator('.prestart .route-pin')).toHaveCount(6)
  await page.getByRole('link', { name: 'Andere route maken' }).click()
  await expect(page.locator('select[name="training"]')).toHaveValue('preset:intervals-400')
})

test('makes a route along new paths, with its own preferences', async ({ page }) => {
  await mockWorld(page, () => ({ status: 200, json: { ways: grid(), cachedAt: Date.now() } }))
  await page.goto('/#/route')
  await page.locator('input[name="start"]').fill('Testlaan 1, \'t Harde')
  await page.locator('input[name="km"]').fill('5')
  await page.getByRole('checkbox', { name: /Langs nieuwe paden/ }).check()
  await page.getByRole('button', { name: 'Maak routes' }).click()
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('nieuw voor jou', { exact: true })).toBeVisible()
  await expect(page.getByText('Al eens geweest')).toBeVisible()
  await page.getByRole('button', { name: 'Verlichting op de kaart' }).click()
  await expect(page.getByText('Al eens geweest')).toHaveCount(0)
  // The usual preferences are untouched.
  await page.getByRole('checkbox', { name: /Langs nieuwe paden/ }).uncheck()
  await expect(page.getByRole('button', { name: /^Voorkeuren: Alleen verlicht/ })).toBeVisible()
})

test('saves a route with its map and opens it without internet', async ({ page, context }) => {
  await mockWorld(page, () => ({ status: 200, json: { ways: grid(), cachedAt: Date.now() } }))
  let fetched = 0
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await page.route('**/service.pdok.nl/**', (route) => {
    fetched++
    return route.fulfill({ body: pixel, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: start.lat, longitude: start.lon })
  await makeRoutes(page, '5')
  await expect(found(page)).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Bewaar op dit toestel' }).click()
  await expect(page.getByText('Route en kaart staan op dit toestel')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bewaard op dit toestel' })).toBeDisabled()
  expect(fetched).toBeGreaterThan(50)

  await context.setOffline(true)
  const saved = page.locator('.kept-routes')
  await saved.getByRole('button', { name: /^Rondje/ }).click()
  await expect(saved.getByText('Kaart: Kadaster, PDOK')).toBeVisible()
  expect(await saved.locator('.route-map img').evaluateAll((images) => images.every((image) => (image as HTMLImageElement).src.startsWith('data:image/png')))).toBe(true)
  await saved.getByRole('button', { name: 'Waar ben ik' }).click()
  await expect(saved.locator('.route-mark')).toBeVisible()
  // A map is always cut off at its edges.
  expect((await findLayoutProblems(page)).filter((problem) => !/-map>/.test(problem))).toEqual([])

  await context.setOffline(false)
  await page.reload()
  await saved.getByRole('button', { name: /^Rondje/ }).click()
  await saved.getByRole('button', { name: 'Verwijderen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Verwijderen' }).click()
  await expect(saved).toBeHidden()
})

test('sends the route to a linked watch', async ({ page }) => {
  await mockWorld(page, () => ({ status: 200, json: { ways: grid(), cachedAt: Date.now() } }))
  await page.route('**/api/watch-app/status', (route) => route.fulfill({ json: { pairedAt: 1 } }))
  let sent: { name: string; points: [number, number][] } | undefined
  await page.route('**/api/watch-app/routes', (route) => {
    sent = route.request().postDataJSON() as typeof sent
    return route.fulfill({ json: { pairedAt: 1 } })
  })
  await makeRoutes(page, '5')
  await page.getByRole('button', { name: 'Naar horloge' }).click()
  await expect(page.getByRole('button', { name: 'Klaar voor horloge' })).toBeVisible()
  expect(sent?.name).toMatch(/^Rondje .* km$/)
  expect(sent?.points.length).toBeGreaterThan(10)
  // A map is cut off at its frame on purpose.
  expect((await findLayoutProblems(page)).filter((problem) => !/warm-map|route-map/.test(problem))).toEqual([])
})
