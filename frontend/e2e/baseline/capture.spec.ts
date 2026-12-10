import { mkdirSync } from 'node:fs'
import { test, type Page } from '@playwright/test'
import { detailFor, FIXED_NOW, snapshot } from './fixtures'
import { baselineScreens } from './screens'

/**
 * Visual baseline: captures every screen of the app under test with a frozen clock and fixed data.
 * BASELINE_TARGET=old (static old app) or new (the SPA); output goes to e2e/baseline/out/<target>/.
 * Compare with `npm run baseline:compare`.
 */
const target = process.env.BASELINE_TARGET ?? 'old'

async function mockEnvironment(page: Page, signedOut: boolean): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW)
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort()
    if (url.pathname === '/sanctum/csrf-cookie') {
      return route.fulfill({ status: 204, headers: { 'Set-Cookie': 'XSRF-TOKEN=baseline; Path=/' } })
    }
    if (!url.pathname.includes('/api/')) return route.continue()
    const path = url.pathname.slice(url.pathname.indexOf('/api/'))
    if (path === '/api/auth/status') {
      return route.fulfill({ json: { authenticated: !signedOut, configured: true, version: '0.0.0-baseline' } })
    }
    if (path === '/api/me') {
      return signedOut ? route.fulfill({ status: 401, json: { message: 'Unauthenticated.' } }) : route.fulfill({ json: { id: '3f2b6c1e-8a4d-4c55-9a77-2b1d0c9e7f10', name: 'Baseline', email: 'baseline@example.test' } })
    }
    if (path === '/api/sync') {
      return signedOut ? route.fulfill({ status: 401, json: { error: 'unauthorized' } }) : route.fulfill({ json: snapshot })
    }
    const detail = /^\/api\/activities\/([^/]+)\/detail$/.exec(path)
    if (detail?.[1]) return route.fulfill({ json: detailFor(decodeURIComponent(detail[1])) })
    return route.fulfill({ status: 404, json: { error: 'not_found' } })
  })
}

for (const screen of baselineScreens) {
  test(`baseline ${screen.name}`, async ({ page }, testInfo) => {
    await mockEnvironment(page, screen.signedOut ?? false)
    page.on('dialog', (dialog) => void dialog.accept())
    if (screen.seed) {
      await page.addInitScript((entries) => {
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(`hl:${key}`, JSON.stringify(value))
      }, screen.seed)
    }
    await page.goto(`/${screen.hash}`)
    await page.waitForLoadState('networkidle')
    if (screen.click) await page.click(screen.click)
    await page.waitForTimeout(300)
    const width = testInfo.project.use.viewport?.width ?? 0
    const dir = `e2e/baseline/out/${target}`
    mkdirSync(dir, { recursive: true })
    const file = `${dir}/${screen.name}-${String(width)}.png`
    await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' })
  })
}
