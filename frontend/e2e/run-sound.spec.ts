import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { screens } from './support/screens'

/**
 * The run screen with the security header of production. The test server sends none, so without this a sound or script
 * that the header blocks would only fail on the phone.
 */
const policy = /Content-Security-Policy "([^"]+)"/.exec(readFileSync(new URL('../../ops/docker/web/Caddyfile', import.meta.url), 'utf8'))?.[1] ?? ''

const SHORT = { id: 'kort-0001', updatedAt: 1, name: 'Kort', items: [{ type: 'step', kind: 'run', duration: 40 }, { type: 'step', kind: 'walk', duration: 5 }] }

type Probe = Window & { blocked: string[]; players: HTMLAudioElement[]; tones: { at: number; stopped: number | null }[]; actions: Record<string, (() => void) | null> }

async function open(page: Page, path: string): Promise<void> {
  await mockApi(page)
  await page.route((url) => url.pathname === '/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } })
  })
  await page.addInitScript((training) => {
    const probe = window as unknown as Probe
    Object.assign(probe, { blocked: [], players: [], tones: [], actions: {} })
    document.addEventListener('securitypolicyviolation', (event) => { probe.blocked.push(`${event.effectiveDirective} ${event.blockedURI}`) })
    window.Audio = new Proxy(window.Audio, { construct: (target, args: [string]) => { const player = new target(...args); probe.players.push(player); return player } })
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the node itself below
    const { start, stop } = OscillatorNode.prototype
    const own = new WeakMap<OscillatorNode, { at: number; stopped: number | null }>()
    OscillatorNode.prototype.start = function (at = 0) { const tone = { at, stopped: null }; own.set(this, tone); probe.tones.push(tone); start.call(this, at) }
    OscillatorNode.prototype.stop = function (at?: number) { const tone = own.get(this); if (tone && at === undefined) tone.stopped = this.context.currentTime; stop.call(this, at) }
    const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession)
    navigator.mediaSession.setActionHandler = (action, handler) => { probe.actions[action] = handler as (() => void) | null; set(action, handler) }
    localStorage.setItem('hl:settings', JSON.stringify({ leadIn: 0, speech: false, heightAsked: true }))
    localStorage.setItem('hl:trainings', JSON.stringify({ [training.id]: training }))
  }, SHORT)
  const response = await page.goto(path)
  expect(response?.headers()['content-security-policy']).toBe(policy)
}

const blocked = (page: Page) => page.evaluate(() => (window as unknown as Probe).blocked)
const activeRun = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('hl:activeRun') ?? 'null') as { runningSince: number | null } | null)

test('the sound that keeps the page awake plays under the header of production', async ({ page }) => {
  expect(policy).toContain("default-src 'self'")
  await open(page, '/#/run/kort-0001')
  await page.locator('[data-act=go]').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as Probe).players[0]?.currentTime ?? 0)).toBeGreaterThan(0.5)
  expect(await blocked(page)).toEqual([])
})

test('the end signal is heard and an earphone cannot start a finished training again', async ({ page }) => {
  await open(page, '/#/run/kort-0001')
  await page.locator('[data-act=go]').click()
  await expect(page.locator('.now-label')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as Probe).actions.play !== null)).toBe(true)
  await page.locator('[data-act=skip]').click()
  await expect(page.locator('.done')).toBeVisible({ timeout: 10_000 })
  const end = await page.evaluate(() => (window as unknown as Probe).tones.slice(-3))
  expect(end).toHaveLength(3)
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => (window as unknown as Probe).tones.slice(-3).map((tone) => tone.stopped))).toEqual([null, null, null])
  expect(await page.evaluate(() => Object.values((window as unknown as Probe).actions))).toEqual([null, null, null, null])
  expect(await activeRun(page)).toBeNull()
})

test('the tap that turns the sound on again after a reload does not pause', async ({ page }) => {
  await open(page, '/#/run/kort-0001')
  await page.locator('[data-act=go]').click()
  // The check looks about once a second, so one exact second can slip by.
  await expect(page.locator('.run-times')).toContainText(/0:(0[3-9]|1\d) bezig/)
  await page.reload()
  await expect(page.getByText('Tik op afspelen om het geluid weer aan te zetten')).toBeVisible()
  await page.locator('[data-act=toggle]').click()
  await expect(page.getByText('Tik op afspelen om het geluid weer aan te zetten')).toBeHidden()
  expect((await activeRun(page))?.runningSince).not.toBeNull()
  await page.locator('[data-act=toggle]').click()
  await expect(page.locator('.now-label')).toHaveText('Pauze')
})

test('no screen needs something that the header blocks', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-375', 'the header is the same at every width')
  test.setTimeout(120_000)
  await page.route(/openstreetmap|pdok|maps\.eox|amazonaws/, (route) => route.abort())
  await open(page, '/#/')
  for (const screen of screens.filter((item) => item.visitor !== 'guest')) {
    await page.goto(screen.path)
    await expect(page.locator('#app > *').first()).toBeVisible()
    // Late parts, like a map or a scene, come after the screen itself.
    await page.waitForTimeout(300)
    expect(await blocked(page), screen.name).toEqual([])
  }
})
