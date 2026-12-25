import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { detailFor, FIXED_NOW, snapshot } from './baseline/fixtures'
import { mockApi } from './support/api-mock'
import { findLayoutProblems } from './support/layout'
import { selectScreens } from './support/screens'

/**
 * Every screen, filled with trainings: no overlap, clipped text, sideways scrolling or small targets, and no
 * violations of WCAG 2.2 AA. On a PR only the changed screens run (see `selectScreens`). An empty app hides most
 * layout mistakes, hence the fixtures. Motion is reduced, so nothing is measured halfway an animation.
 */
for (const screen of selectScreens(process.env.E2E_CHANGED_FILES)) {
  test(`${screen.name} has a sound layout and passes axe`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.clock.setFixedTime(FIXED_NOW)
    await mockApi(page, screen.visitor ?? 'owner')
    await page.route('**/api/sync', (route) => route.fulfill({ json: snapshot }))
    await page.route('**/api/activities/*/detail', (route) => {
      const id = new URL(route.request().url()).pathname.split('/').at(-2) ?? ''
      return route.fulfill({ json: detailFor(decodeURIComponent(id)) })
    })
    await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())
    await page.goto(screen.path)
    await expect(page.locator('#app')).not.toBeEmpty()
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => document.fonts.ready)

    // Soft, so one run reports both the layout and the accessibility problems of a screen.
    expect.soft(await findLayoutProblems(page), 'layout').toEqual([])
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    const problems = violations.flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')} (${node.failureSummary ?? rule.help})`))
    expect.soft(problems, 'axe').toEqual([])
  })
}
