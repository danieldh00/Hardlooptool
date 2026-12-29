import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { entryOf, refreshWhenOutdated } from '../useFreshBuild'

const page = (build: string) => `<script type="module" crossorigin src="/assets/index-${build}.js"></script>`

function serve(html: string, ok = true): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, text: () => Promise.resolve(html) }))
}

describe('useFreshBuild', () => {
  const reload = vi.fn()

  beforeEach(() => {
    sessionStorage.clear()
    reload.mockClear()
    document.body.innerHTML = page('old_1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('finds the entry script of a page', () => {
    expect(entryOf(page('Ab-1_x'))).toBe('/assets/index-Ab-1_x.js')
    expect(entryOf('<h1>502</h1>')).toBeNull()
  })

  it('reloads once for a new build', async () => {
    serve(page('new_2'))
    expect(await refreshWhenOutdated(() => 'dashboard', reload)).toBe(true)
    expect(await refreshWhenOutdated(() => 'dashboard', reload)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('leaves the same build, an error page and a failed request alone', async () => {
    serve(page('old_1'))
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
    serve('<h1>502</h1>')
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
    serve(page('new_2'), false)
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it.each(['run', 'edit', 'log', 'log-new', 'coach', 'settings', 'login', undefined])('never reloads on %s', async (name) => {
    serve(page('new_2'))
    expect(await refreshWhenOutdated(() => name, reload)).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not reload when a workout starts during the check', async () => {
    serve(page('new_2'))
    let screen = 'home'
    const check = refreshWhenOutdated(() => screen, reload)
    screen = 'run'
    expect(await check).toBe(false)
  })

  it('waits while a dialog is open or a field has focus', async () => {
    serve(page('new_2'))
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>')
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
    document.querySelector('[role="dialog"]')?.remove()
    document.body.insertAdjacentHTML('beforeend', '<input>')
    document.querySelector('input')?.focus()
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
  })

  it('asks the service worker for the new files first when the phone still holds the old page', async () => {
    serve(page('new_2'))
    let kept = page('old_1')
    const update = vi.fn(() => Promise.resolve())
    vi.stubGlobal('caches', { match: () => Promise.resolve({ text: () => Promise.resolve(kept) }) })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: {}, getRegistration: () => Promise.resolve({ update }) } })
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
    await vi.waitFor(() => { expect(update).toHaveBeenCalledOnce() })
    kept = page('new_2')
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(true)
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })

  it('does nothing without a built entry script', async () => {
    document.body.innerHTML = ''
    serve(page('new_2'))
    expect(await refreshWhenOutdated(() => 'home', reload)).toBe(false)
  })
})
