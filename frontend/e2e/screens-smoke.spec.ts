import { expect, test } from '@playwright/test'

import { mockApi } from './support/api-mock'
import { screens } from './support/screens'

/**
 * Every screen opens without script errors, with its navigation inside the viewport and without sideways
 * page scroll. Runs in all projects, including the iPhone project on WebKit (Safari engine), where
 * layout bugs like a tab bar outside the screen show up that Chromium does not have.
 */
for (const screen of screens) {
  test(`opens ${screen.name} without errors`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await mockApi(page, screen.visitor ?? 'owner')
    await page.goto(screen.path)
    await expect(page.locator('#app')).not.toBeEmpty()
    await page.waitForLoadState('networkidle')

    expect(errors).toEqual([])
    // `#app` cuts off what is too wide, so look inside it as well.
    const sideways = await page.evaluate(() => Math.max(...[document.documentElement, document.getElementById('app')].map((el) => (el ? el.scrollWidth - el.clientWidth : 0))))
    expect(sideways, 'page scrolls sideways').toBeLessThanOrEqual(1)

    const nav = page.getByRole('navigation').first()
    if (await nav.isVisible()) {
      const box = await nav.boundingBox()
      const viewport = page.viewportSize()
      expect(box, 'navigation has a box').not.toBeNull()
      if (box && viewport) {
        expect(box.x + box.width, 'navigation wider than the screen').toBeLessThanOrEqual(viewport.width + 1)
        expect(box.y + box.height, 'navigation below the screen').toBeLessThanOrEqual(viewport.height + 1)
      }
    }
  })
}
