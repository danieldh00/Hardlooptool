import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'

/** Screens that look at where all trainings went: heat map, the same routes and own segments. */

const DAY = 86_400_000
const SAMPLES = 1000
/** A round loop of about 5 km near the same place; `turn` makes it a different one. */
const loop = (turn: number): [number, number][] =>
  Array.from({ length: SAMPLES }, (_, i) => {
    const angle = (i / (SAMPLES - 1)) * 2 * Math.PI + turn
    return [52.42 + 0.0072 * Math.sin(angle) + turn * 0.004, 5.83 + 0.0118 * Math.cos(angle) + turn * 0.01]
  })

function encode(points: [number, number][], seconds: number): string {
  const number = (value: number): string => {
    let rest = value < 0 ? -value * 2 - 1 : value * 2
    let out = ''
    for (; rest >= 32; rest = Math.floor(rest / 32)) out += String.fromCharCode((rest % 32) + 95)
    return out + String.fromCharCode(rest + 63)
  }
  let previous = [0, 0, 0]
  return points.map(([lat, lon], i) => {
    const now = [Math.round(lat * 1e5), Math.round(lon * 1e5), Math.round((i / (points.length - 1)) * seconds)]
    const text = now.map((value, k) => number(value - (previous[k] ?? 0))).join('')
    previous = now
    return text
  }).join('')
}
const every = (points: [number, number][]): [number, number][] => points.filter((_, i) => i % 4 === 0 || i === points.length - 1)

const runs = Array.from({ length: 9 }, (_, i) => ({ id: `strava-10${String(i)}`, name: 'Rondje', seconds: 1500 + ((i * 53) % 200), turn: i % 3 === 2 ? 1 : 0 }))
const activities = runs.map((run, i) => ({ id: run.id, updatedAt: 1, name: run.name, sport: 'Run', source: i % 2 ? 'garmin' : 'strava', startedAt: Date.now() - (i + 1) * 9 * DAY, distance: 5000, movingTime: run.seconds, elapsedTime: run.seconds, avgHr: 150, detail: 'ok' }))
const tracks = runs.map((run) => ({ id: run.id, points: encode(every(loop(run.turn)), run.seconds) }))

async function open(page: Page, path: string): Promise<void> {
  await mockApi(page)
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
  await page.route('**/*open-meteo.com/**', (route) => route.abort())
  await page.route('**/api/sync', (route) => route.fulfill({ json: { trainings: [], history: [], profile: [], activities } }))
  await page.route('**/api/tracks*', (route) => {
    // In two pages, as with a long history.
    const after = Number(new URL(route.request().url()).searchParams.get('after'))
    return route.fulfill({ json: { tracks: after === 0 ? tracks.slice(0, 5) : after === 5 ? tracks.slice(5) : [], next: after === 0 ? 5 : 9, more: after === 0 } })
  })
  await page.route('**/api/activities/*/detail', (route) => {
    const run = runs.find((item) => route.request().url().includes(item.id))
    const ll = loop(run?.turn ?? 0)
    const t = ll.map((_, i) => Math.round((i / (SAMPLES - 1)) * (run?.seconds ?? 0)))
    return route.fulfill({ json: { activity: {}, streams: { t, d: ll.map((_, i) => i * 5), hr: null, alt: null, ll } } })
  })
  let segments: Record<string, unknown>[] = []
  await page.route('**/api/segments**', (route) => {
    const request = route.request()
    if (request.method() === 'POST') segments = [...segments, { id: `0193a1c2-7d4e-7f00-8a00-00000000000${String(segments.length)}`, ...(request.postDataJSON() as Record<string, unknown>) }]
    if (request.method() === 'DELETE') segments = segments.filter((segment) => !request.url().endsWith(String(segment.id)))
    return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: { segments } })
  })
  await page.goto(path)
}

test('the heat map draws every training and can be moved and zoomed', async ({ page }) => {
  await open(page, '/#/inzicht/warmtekaart')
  await expect(page.getByText('9 trainingen met GPS, samen 45 km.')).toBeVisible()
  const lit = () => page.locator('.heat-map canvas').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? []
    let count = 0
    for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 0) count++
    return count
  })
  expect(await lit()).toBeGreaterThan(500)
  expect(await findLayoutProblems(page)).toEqual([])
  const tile = page.locator('.heat-map img').first()
  const before = await tile.getAttribute('src')
  await page.getByRole('button', { name: 'Inzoomen' }).click()
  await expect(tile).not.toHaveAttribute('src', before ?? '')
  // Dragged far away nothing is left in view.
  const box = await page.locator('.heat-map').boundingBox()
  if (!box) throw new Error('no map')
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(box.x + 40, box.y + 40)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 60, box.y + box.height - 60)
    await page.mouse.up()
  }
  expect(await lit()).toBe(0)
})

test('lines stay available without a connection', async ({ page }) => {
  await open(page, '/#/inzicht/rondjes')
  await expect(page.locator('.insight li')).toHaveCount(2)
  await page.route('**/api/segments**', (route) => route.abort())
  await page.reload()
  await expect(page.locator('.insight li')).toHaveCount(2)
})

test('routes done more than once are grouped, and open with all times', async ({ page }) => {
  await open(page, '/#/inzicht/rondjes')
  await expect(page.locator('.insight li').first()).toContainText('6 keer')
  expect(await findLayoutProblems(page)).toEqual([])
  await page.locator('.insight li a').first().click()
  await expect(page.getByRole('heading', { name: 'Zelfde route' })).toBeVisible()
  await expect(page.getByText(/van 6 keer, .* gemiddeld/)).toBeVisible()
  await expect(page.locator('.effort-list li.current')).toHaveCount(1)
})

test('a segment is made from a training, times every run on it, and can be removed', async ({ page }) => {
  await open(page, '/#/analyse/strava-100')
  await page.getByRole('button', { name: 'Segment maken' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Einde, na').fill('1000')
  await expect(dialog.getByLabel('Begin, na')).toHaveValue('900')
  await dialog.getByLabel('Begin, na').fill('500')
  await dialog.getByLabel('Einde, na').fill('2000')
  await expect(dialog.locator('.route-part')).toHaveCount(1)
  await dialog.getByLabel('Naam').fill('Lange bocht')
  await dialog.getByRole('button', { name: 'Opslaan' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('link', { name: /Lange bocht/ }).click()
  await page.getByRole('button', { name: /Lange bocht/ }).click()
  await expect(page.getByRole('button', { name: /Lange bocht/ })).toContainText('6 keer gedaan')
  await expect(page.getByRole('list', { name: 'Tijden op Lange bocht' }).locator('li')).toHaveCount(5)
  await page.getByRole('button', { name: 'Alle 6 tonen' }).click()
  await expect(page.getByRole('list', { name: 'Tijden op Lange bocht' }).locator('li')).toHaveCount(6)
  expect(await findLayoutProblems(page)).toEqual([])
  await page.getByRole('button', { name: 'Verwijderen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Verwijderen' }).click()
  await expect(page.getByText('Een segment is een vast stuk weg')).toBeVisible()
})

/** Streets through the loops: every loop itself is a path, plus two paths where nobody ever was, and one that is closed. */
const roads = [
  ...[0, 1].map((turn, i) => ({ id: i + 1, tags: { highway: 'path' }, geometry: every(loop(turn)).map(([lat, lon]) => ({ lat, lon })) })),
  { id: 3, tags: { highway: 'track' }, geometry: [{ lat: 52.413, lon: 5.82 }, { lat: 52.43, lon: 5.84 }] },
  { id: 4, tags: { highway: 'track' }, geometry: [{ lat: 52.43, lon: 5.82 }, { lat: 52.413, lon: 5.84 }] },
  { id: 5, tags: { highway: 'track', access: 'military' }, geometry: [{ lat: 52.42, lon: 5.8 }, { lat: 52.42, lon: 5.86 }] },
]

test('the map of new paths tells how much is known, goes back in time and leads to a route', async ({ page }) => {
  await open(page, '/#/inzicht')
  await page.route('**/api/roads?**', (route) => route.fulfill({ json: { ways: roads, cachedAt: Date.now() } }))
  await page.getByRole('link', { name: /Ontdek je omgeving/ }).click()
  // Two loops of about 5 km known, two tracks of over 2 km not.
  await expect(page.locator('.known')).toContainText(/70%\s*van alle paden binnen 4 km/)
  await expect(page.locator('.finds li')).toHaveCount(2)
  expect(await findLayoutProblems(page)).toEqual([])
  const slider = page.getByRole('slider')
  await slider.focus()
  await page.keyboard.press('Home')
  await expect(page.locator('.known')).toContainText('0%')
  await page.getByRole('button', { name: 'Afspelen' }).click()
  await expect(page.locator('.known')).toContainText('70%')
  await expect(page.getByRole('button', { name: 'Afspelen' })).toBeVisible()
  await page.getByRole('link', { name: 'Maak een route langs nieuwe paden' }).click()
  await expect(page.getByRole('checkbox', { name: /Langs nieuwe paden/ })).toBeChecked()
  await expect(page.getByRole('button', { name: /^Voorkeuren: Maakt niet uit, bospaden/ })).toBeVisible()
})

test('the map of new paths says so when the roads cannot be fetched, and tries again', async ({ page }) => {
  await open(page, '/#/inzicht')
  await page.route('**/overpass*/**', (route) => route.abort())
  await page.route('**/maps.mail.ru/**', (route) => route.abort())
  await page.route('**/api/roads?**', (route) => route.fulfill({ status: 424, json: { error: 'overpass_unavailable', message: 'x' } }))
  await page.getByRole('link', { name: /Ontdek je omgeving/ }).click()
  await expect(page.getByText('De paden ophalen lukte niet.')).toBeVisible()
  await page.route('**/api/roads?**', (route) => route.fulfill({ json: { ways: roads, cachedAt: Date.now() } }))
  await page.getByRole('button', { name: 'Opnieuw proberen' }).click()
  await expect(page.locator('.known')).toBeVisible()
})
