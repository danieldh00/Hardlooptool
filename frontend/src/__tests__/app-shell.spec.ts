import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The skeleton in index.html must show the same tab bar as App.vue, or the menu jumps when Vue takes over. */
describe('app shell in index.html', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
  const app = readFileSync(resolve(process.cwd(), 'src/App.vue'), 'utf8')

  it('has the same tabs as App.vue', () => {
    const fromApp = [...app.matchAll(/\{ to: '([^']+)', label: '([^']+)', name: '([^']+)'/g)].map((m) => [m[1], m[3], m[2]])
    const fromHtml = [...html.matchAll(/<a href="#([^"]+)"><svg><use href="#tab-([^"]+)" \/><\/svg><span class="visually-hidden">([^<]+)<\/span><\/a>/g)].map((m) => [m[1], m[2], m[3]])
    expect(fromApp).toHaveLength(6)
    expect(fromHtml).toEqual(fromApp)
    for (const [, name] of fromApp) expect(html).toContain(`<symbol id="tab-${String(name)}"`)
  })

  it('renders the topbar and the main area', () => {
    expect(html).toContain('<div class="topbar">')
    expect(html).toContain('<main id="app"></main>')
    expect(html).toContain('<nav class="tabs"')
  })
})
