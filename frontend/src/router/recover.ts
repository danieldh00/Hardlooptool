/**
 * After a release the files of a screen that was not opened before can be gone, from the phone and from the server. A reload at
 * the address that was asked for brings the new version. Once: when that does not help, the user hears it.
 */
const RETRIED = 'hl:reloadedScreen'
const NOT_LOADED = /dynamically imported module|importing a module script failed|unable to preload css/i

export function recoverScreen(
  error: unknown,
  href: string,
  warn: (text: string) => void,
  reload: (href: string) => void = (target) => {
    window.history.replaceState(null, '', target)
    window.location.reload()
  },
): void {
  if (!(error instanceof Error) || !NOT_LOADED.test(error.message)) return
  if (!navigator.onLine || sessionStorage.getItem(RETRIED) !== null) {
    warn('Dit scherm laden lukte niet. Probeer het opnieuw met beter bereik.')
    return
  }
  sessionStorage.setItem(RETRIED, href)
  reload(href)
}

/** A screen opened: the next failure may reload again. */
export function screenLoaded(): void {
  sessionStorage.removeItem(RETRIED)
}
