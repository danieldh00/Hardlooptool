/**
 * The back button of the phone closes the open sheet instead of leaving the screen. The history itself is left alone:
 * the router puts the address back when a guard refuses the step.
 */
const open: (() => void)[] = []
/** The sheet that was on top when back was pressed. Only valid for the navigation that starts right then. */
let pressed: (() => void) | null = null

window.addEventListener('popstate', () => {
  pressed = open.at(-1) ?? null
  setTimeout(() => {
    pressed = null
  }, 0)
})

/** Registers an open sheet; call the result when it closes. */
export function closeOnBack(close: () => void): () => void {
  open.push(close)
  return () => {
    const index = open.indexOf(close)
    if (index >= 0) open.splice(index, 1)
  }
}

/** Navigation guard: refuses the step back while a sheet is open, and closes that sheet. */
export function backGuard(): boolean {
  const close = pressed
  pressed = null
  close?.()
  return close === null
}
