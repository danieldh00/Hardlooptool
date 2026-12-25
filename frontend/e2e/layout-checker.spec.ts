import { expect, test } from '@playwright/test'

import { findLayoutProblems } from './support/layout'
import { selectScreens, type Screen } from './support/screens'

/** Self-tests: each layout rule must catch a known-bad page, and pass a known-good one. */
test.describe('layout checker', () => {
  test.skip(({ viewport }) => viewport?.width !== 1440, 'viewport-independent; runs once')

  const page = (body: string) => `<!doctype html><html><body style="margin:0">${body}</body></html>`

  test('passes a clean page', async ({ page: p }) => {
    await p.setContent(page('<div style="display:flex;gap:8px"><button style="width:44px;height:44px">a</button><button style="width:44px;height:44px">b</button></div>'))
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('detects horizontal overflow', async ({ page: p }) => {
    await p.setContent(page('<div style="width:3000px;height:10px"></div>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('page overflows horizontally')
  })

  test('detects overlapping siblings', async ({ page: p }) => {
    await p.setContent(page('<div><div style="height:40px;margin-bottom:-20px">a</div><div style="height:40px">b</div></div>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('overlap:')
  })

  test('compares only text inside a drawing, not shapes drawn over each other', async ({ page: p }) => {
    const svg = (shapes: string) => page(`<svg width="200" height="100">${shapes}</svg>`)
    await p.setContent(svg('<rect width="200" height="100"/><path d="M0 0L200 100"/><text x="10" y="40">120</text>'))
    expect(await findLayoutProblems(p)).toEqual([])
    await p.setContent(svg('<text x="10" y="40">120 bpm</text><text x="20" y="42">130 bpm</text>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('overlap:')
  })

  test('measures a small link with its stretched click area', async ({ page: p }) => {
    const row = (css: string) => page(`<style>a { display: block; height: 20px } ${css}</style><div style="position:relative;height:48px"><a href="#x">rij</a></div>`)
    await p.setContent(row('a::after { content: ""; position: absolute; inset: 0 }'))
    expect(await findLayoutProblems(p)).toEqual([])
    await p.setContent(row(''))
    expect((await findLayoutProblems(p)).join('\n')).toContain('target smaller than 24px')
  })

  test('detects clipped text', async ({ page: p }) => {
    await p.setContent(page('<div style="width:40px;overflow:hidden;white-space:nowrap">een veel te lange tekst</div>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('clipped content')
  })

  test('exempts a form field with a long value from the clipping rule', async ({ page: p }) => {
    await p.setContent(page('<label>Naam <input style="width:80px;height:44px" value="een veel te lange waarde voor dit veld"></label>'))
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('accepts single-line text that ends in an ellipsis', async ({ page: p }) => {
    await p.setContent(page('<p style="width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">een veel te lange tekst</p>'))
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('accepts an ellipsis through a display: contents wrapper (as Vue components can render)', async ({ page: p }) => {
    await p.setContent(page('<p style="width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"><span style="display:contents">een veel te lange tekst</span></p>'))
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('flags an ellipsis box whose cut-off content is a block-level child (no ellipsis renders)', async ({ page: p }) => {
    await p.setContent(page('<div style="width:80px;overflow:hidden;text-overflow:ellipsis"><div style="width:200px;height:20px">blok</div></div>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('clipped content')
  })

  test('flags an ellipsis on a flex box (no ellipsis renders on flex items)', async ({ page: p }) => {
    await p.setContent(page('<div style="display:flex;width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">een veel te lange tekst</div>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('clipped content')
  })

  test('flags a fixed box outside the viewport even inside a clipping container', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(page('<div style="overflow:hidden;height:40px"><div style="position:fixed;left:300px;top:0;width:200px;height:20px">vast</div></div>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('outside viewport')
  })

  test('flags an absolute box that escapes a clipping container below its containing block', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(
      page('<div style="position:relative"><div style="overflow:hidden;height:40px"><div style="position:absolute;left:300px;top:0;width:200px;height:20px">los</div></div></div>'),
    )
    expect((await findLayoutProblems(p)).join('\n')).toContain('outside viewport')
  })

  test('reports an absolute box cut by its own containing block as clipped, not as outside the viewport', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(
      page('<div style="position:relative;overflow:hidden;height:40px"><div style="position:absolute;left:300px;top:0;width:200px;height:20px">binnen</div></div>'),
    )
    expect(await findLayoutProblems(p)).toEqual(['clipped content: <div> "binnen"'])
  })

  test('detects too small targets', async ({ page: p }) => {
    await p.setContent(page('<button style="width:16px;height:16px;padding:0">x</button>'))
    expect((await findLayoutProblems(p)).join('\n')).toContain('target smaller than 24px')
  })

  test('exempts links inside running text from the target size rule', async ({ page: p }) => {
    await p.setContent(page('<p style="font-size:12px;line-height:16px">Lees <a href="#x">meer</a> hier.</p>'))
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('accepts content that scrolls sideways inside a scroll container', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(
      page(
        '<div data-layout-scroll-x style="overflow-x:auto;display:flex;gap:8px">' +
          '<section style="flex:0 0 280px;height:100px">a</section><section style="flex:0 0 280px;height:100px">b</section>' +
          '</div>',
      ),
    )
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('still flags a scroll container that itself sticks out of the viewport', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(
      page('<div data-layout-scroll-x style="overflow-x:auto;width:500px;height:20px;position:absolute"><div style="width:900px;height:10px"></div></div>'),
    )
    expect((await findLayoutProblems(p)).join('\n')).toContain('outside viewport: <div> ""')
  })

  test('flags a too-wide child in a vertical scroll area (overflow-y alone makes overflow-x auto)', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(page('<div style="overflow-y:auto;height:100px"><div style="width:600px;height:20px"></div></div>'))
    const problems = (await findLayoutProblems(p)).join('\n')
    expect(problems).toContain('unintended horizontal scroll')
    expect(problems).toContain('outside viewport')
  })

  test('does not count wrapped inline siblings as overlapping', async ({ page: p }) => {
    await p.setViewportSize({ width: 375, height: 600 })
    await p.setContent(
      page('<p style="width:200px;margin:0"><span>Een lange zin die over meerdere regels loopt</span> <strong>en verder gaat</strong></p>'),
    )
    expect(await findLayoutProblems(p)).toEqual([])
  })

  test('respects data-layout-ignore', async ({ page: p }) => {
    await p.setContent(page('<div data-layout-ignore style="width:3000px;height:10px;position:absolute"></div>'))
    expect((await findLayoutProblems(p)).filter((x) => !x.startsWith('page overflows'))).toEqual([])
  })
})

test.describe('screen selection', () => {
  test.skip(({ viewport }) => viewport?.width !== 1440, 'viewport-independent; runs once')

  const all: Screen[] = [
    { name: 'a', path: '/a', view: 'src/views/AView.vue' },
    { name: 'b', path: '/b', view: 'src/views/BView.vue' },
  ]

  test('runs all screens without a change list', () => {
    expect(selectScreens(undefined, all)).toEqual(all)
  })

  test('runs only changed views', () => {
    expect(selectScreens('src/views/BView.vue\nREADME.md', all).map((s) => s.name)).toEqual(['b'])
  })

  test('runs all screens when shared code changed', () => {
    expect(selectScreens('src/views/BView.vue\nsrc/components/Card.vue', all)).toEqual(all)
  })

  test('runs all screens when a non-screen file under src/views changed', () => {
    expect(selectScreens('src/views/projects/ProjectCard.vue', all)).toEqual(all)
  })

  test('runs all screens when the test setup changed', () => {
    expect(selectScreens('e2e/support/layout.ts', all)).toEqual(all)
  })

  test('runs all screens when the e2e workflow changed', () => {
    expect(selectScreens('.github/workflows/e2e.yml', all)).toEqual(all)
    expect(selectScreens('.env.production', all)).toEqual(all)
    expect(selectScreens('tsconfig.app.json', all)).toEqual(all)
  })

  test('runs nothing for a PR without frontend changes', () => {
    expect(selectScreens('', all)).toEqual([])
  })

  test('runs nothing when no frontend source changed', () => {
    expect(selectScreens('README.md\nCLAUDE.md', all)).toEqual([])
  })
})
