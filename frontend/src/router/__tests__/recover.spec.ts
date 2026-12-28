import { beforeEach, describe, expect, it, vi } from 'vitest'

import { recoverScreen, screenLoaded } from '../recover'

const gone = new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/CoachView-1.js')

describe('a screen whose files are gone', () => {
  const warn = vi.fn()
  const reload = vi.fn()

  beforeEach(() => {
    sessionStorage.clear()
    vi.clearAllMocks()
  })

  it('reloads once at the address that was asked for, then says so', () => {
    recoverScreen(gone, '#/coach', warn, reload)
    expect(reload).toHaveBeenCalledExactlyOnceWith('#/coach')
    recoverScreen(gone, '#/coach', warn, reload)
    expect(reload).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledOnce()
    screenLoaded()
    recoverScreen(new TypeError('Importing a module script failed.'), '#/week', warn, reload)
    expect(reload).toHaveBeenLastCalledWith('#/week')
  })

  it('leaves other errors alone and does not reload without a connection', () => {
    recoverScreen(new Error('something else'), '#/coach', warn, reload)
    expect(warn).not.toHaveBeenCalled()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    recoverScreen(gone, '#/coach', warn, reload)
    expect(reload).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledOnce()
    vi.restoreAllMocks()
  })
})
