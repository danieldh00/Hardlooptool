/** The element that scrolls the page: `<main id="app">` in the fixed phone shell (< 900 px), else the document. */
export function scroller(): Element {
  const main = document.getElementById('app')
  if (main !== null && getComputedStyle(main).overflowY === 'auto') return main
  return document.scrollingElement ?? document.documentElement
}
