import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The skeleton in index.html must show the same tab bar as App.vue, or the menu jumps when Vue takes over. */
describe('app shell in index.html', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
  const app = readFileSync(resolve(process.cwd(), 'src/App.vue'), 'utf8')

  it('has the same tabs as App.vue', () => {
    const fromApp = [...app.matchAll(/\{ to: '([^']+)', icon: '[^']+', label: '([^']+)'/g)].map((m) => [m[1], m[2]])
    const fromHtml = [...html.matchAll(/<a href="#([^"]+)"><span[^>]*>.*?<\/span>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]])
    expect(fromApp).toHaveLength(5)
    // The brand link ("#/") has no icon span, so only the tab links match.
    expect(fromHtml).toEqual(fromApp)
  })

  it('renders the topbar and the main area', () => {
    expect(html).toContain('<header class="topbar">')
    expect(html).toContain('<main id="app"></main>')
    expect(html).toContain('<nav class="tabs"')
  })
})
